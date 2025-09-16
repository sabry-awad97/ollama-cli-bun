import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  jsonSchema,
  type ModelMessage,
  stepCountIs,
  streamText,
  type ToolSet,
} from "ai";
import "dotenv/config";
import inquirer from "inquirer";
import { ollama } from "ollama-ai-provider-v2";
import { z } from "zod";

const modelName = "qwen3:8b"; // Replace with your model name
const messages: ModelMessage[] = [];

// Zod schemas for validation
const ServerConfigSchema = z.object({
  command: z.string().min(1, "Command cannot be empty"),
  args: z.array(z.string()).optional().default([]),
  env: z.record(z.string()).optional(),
});

const ServersConfigSchema = z.object({
  mcpServers: z.record(z.string(), ServerConfigSchema),
});

type ServersConfig = z.infer<typeof ServersConfigSchema>;

const servers: ServersConfig = {
  mcpServers: {
    time: {
      command: "mcp-server-time",
      args: [],
    },
    weather: {
      command: "mcp-server-weather",
      args: [],
    },
  },
};

interface ServerClient {
  client: Client;
  serverName: string;
}

function mapMcpToolsToAiTools(
  serverClients: ServerClient[],
  allTools: Array<{
    name: string;
    description?: string;
    inputSchema: unknown;
    serverName: string;
  }>
): ToolSet {
  return allTools.reduce((acc, tool) => {
    const serverClient = serverClients.find(
      (sc) => sc.serverName === tool.serverName
    );
    if (!serverClient) {
      console.warn(`No client found for server: ${tool.serverName}`);
      return acc;
    }

    acc[tool.name] = {
      description: tool.description ?? "No description",
      inputSchema: jsonSchema(tool.inputSchema),
      execute: async (args: Record<string, any>) => {
        try {
          const result = await serverClient.client.callTool({
            name: tool.name,
            arguments: args,
          });
          return result;
        } catch (error) {
          throw error;
        }
      },
    };

    return acc;
  }, {} as ToolSet);
}

async function connectToServers(
  serverConfig: ServersConfig["mcpServers"]
): Promise<{
  serverClients: ServerClient[];
  allTools: Array<{
    name: string;
    description?: string;
    inputSchema: unknown;
    serverName: string;
  }>;
}> {
  const serverClients: ServerClient[] = [];
  const allTools: Array<{
    name: string;
    description?: string;
    inputSchema: unknown;
    serverName: string;
  }> = [];

  for (const [serverName, rawConfig] of Object.entries(serverConfig)) {
    try {
      console.log(`Connecting to ${serverName} server...`);

      // Validate server configuration with Zod
      const config = ServerConfigSchema.parse(rawConfig);

      const transport = new StdioClientTransport({
        command: config.command,
        args: config.args,
        env: config.env,
      });

      const client = new Client({
        name: "ollama-cli-client",
        version: "1.0.0",
      });

      await client.connect(transport);
      const { tools } = await client.listTools();

      serverClients.push({ client, serverName });

      // Add server name to each tool for tracking
      const toolsWithServer = tools.map((tool) => ({
        ...tool,
        serverName,
      }));

      allTools.push(...toolsWithServer);
      console.log(
        `✓ Connected to ${serverName} (${tools.length} tools available)`
      );
    } catch (error) {
      if (error instanceof z.ZodError) {
        console.error(
          `❌ Invalid configuration for ${serverName} server:`,
          error.errors
        );
      } else {
        console.error(`❌ Failed to connect to ${serverName} server:`, error);
      }
    }
  }

  return { serverClients, allTools };
}

async function main() {
  console.log("🚀 Starting Ollama CLI with multiple MCP servers...\n");

  // Validate the entire servers configuration
  try {
    ServersConfigSchema.parse(servers);
  } catch (error) {
    if (error instanceof z.ZodError) {
      console.error("❌ Invalid servers configuration:", error.errors);
      process.exit(1);
    }
  }

  // Connect to all configured servers
  const { serverClients, allTools } = await connectToServers(
    servers.mcpServers
  );

  if (serverClients.length === 0) {
    console.error("❌ No servers connected successfully. Exiting...");
    process.exit(1);
  }

  console.log(
    `\n✅ Successfully connected to ${serverClients.length} server(s)`
  );
  console.log(`📦 Total tools available: ${allTools.length}\n`);

  // Map all tools from all servers to AI tools
  const aiTools = mapMcpToolsToAiTools(serverClients, allTools);

  while (true) {
    const { userInput } = await inquirer.prompt([
      {
        type: "input",
        name: "userInput",
        message: "You:",
        validate: (input: string) => {
          if (!input.trim()) {
            return "Please enter a message.";
          }
          return true;
        },
      },
    ]);

    messages.push({ role: "user", content: userInput });

    const result = streamText({
      model: ollama(modelName),
      providerOptions: { ollama: { think: true } },
      messages,
      tools: aiTools,
      stopWhen: stepCountIs(5),
      onStepFinish: async ({ toolResults }) => {
        if (toolResults.length) {
          console.log(JSON.stringify(toolResults, null, 2));
        }
      },
    });

    let fullResponse = "";
    process.stdout.write("\nAssistant: ");
    for await (const delta of result.textStream) {
      fullResponse += delta;
      process.stdout.write(delta);
    }
    process.stdout.write("\n\n");

    messages.push({ role: "assistant", content: fullResponse });
  }
}

main().catch(console.error);
