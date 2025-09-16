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
import chalk from "chalk";
import figlet from "figlet";
import gradient, { rainbow } from "gradient-string";
import ora from "ora";
import boxen from "boxen";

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
  },
};

interface ServerClient {
  client: Client;
  serverName: string;
}

interface EnhancedTool {
  name: string;
  originalName: string;
  description?: string;
  inputSchema: unknown;
  serverName: string;
}

function createUniqueToolName(
  toolName: string,
  serverName: string,
  existingNames: Set<string>
): string {
  if (!existingNames.has(toolName)) {
    return toolName;
  }

  // If there's a conflict, prefix with server name
  const prefixedName = `${serverName}_${toolName}`;
  if (!existingNames.has(prefixedName)) {
    return prefixedName;
  }

  // If still conflicts, add a counter
  let counter = 1;
  let uniqueName = `${serverName}_${toolName}_${counter}`;
  while (existingNames.has(uniqueName)) {
    counter++;
    uniqueName = `${serverName}_${toolName}_${counter}`;
  }

  return uniqueName;
}

function mapMcpToolsToAiTools(
  serverClients: ServerClient[],
  allTools: Array<{
    name: string;
    description?: string;
    inputSchema: unknown;
    serverName: string;
  }>
): { aiTools: ToolSet; toolMapping: Map<string, EnhancedTool> } {
  const toolMapping = new Map<string, EnhancedTool>();
  const existingNames = new Set<string>();
  const conflicts: string[] = [];

  // First pass: identify conflicts and create unique names
  const enhancedTools: EnhancedTool[] = allTools.map((tool) => {
    const uniqueName = createUniqueToolName(
      tool.name,
      tool.serverName,
      existingNames
    );

    if (uniqueName !== tool.name) {
      conflicts.push(
        `${chalk.yellow(tool.name)} → ${chalk.cyan(
          uniqueName
        )} (from ${chalk.magenta(tool.serverName)})`
      );
    }

    existingNames.add(uniqueName);

    const enhancedTool: EnhancedTool = {
      name: uniqueName,
      originalName: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema,
      serverName: tool.serverName,
    };

    toolMapping.set(uniqueName, enhancedTool);
    return enhancedTool;
  });

  // Log conflicts if any
  if (conflicts.length > 0) {
    console.log(
      boxen(
        chalk.bold.yellow("⚠️  Tool Name Conflicts Resolved:\n\n") +
          conflicts.join("\n"),
        {
          padding: 1,
          margin: 1,
          borderStyle: "round",
          borderColor: "yellow",
        }
      )
    );
  }

  // Second pass: create AI tools
  const aiTools = enhancedTools.reduce((acc, tool) => {
    const serverClient = serverClients.find(
      (sc) => sc.serverName === tool.serverName
    );
    if (!serverClient) {
      console.warn(chalk.red(`No client found for server: ${tool.serverName}`));
      return acc;
    }

    acc[tool.name] = {
      description: `${tool.description ?? "No description"} ${chalk.dim(
        `[from ${tool.serverName}]`
      )}`,
      inputSchema: jsonSchema(tool.inputSchema),
      execute: async (args: Record<string, any>) => {
        const spinner = ora(
          `Executing ${chalk.cyan(tool.originalName)} on ${chalk.magenta(
            tool.serverName
          )}`
        ).start();
        try {
          const result = await serverClient.client.callTool({
            name: tool.originalName, // Use original name for the actual call
            arguments: args,
          });
          spinner.succeed(
            `${chalk.green("✓")} ${chalk.cyan(tool.originalName)} completed`
          );
          return result;
        } catch (error) {
          spinner.fail(
            `${chalk.red("✗")} ${chalk.cyan(tool.originalName)} failed`
          );
          throw error;
        }
      },
    };

    return acc;
  }, {} as ToolSet);

  return { aiTools, toolMapping };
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

  console.log(chalk.cyan("🔌 Connecting to MCP servers...\n"));

  for (const [serverName, rawConfig] of Object.entries(serverConfig)) {
    const spinner = ora(
      `Connecting to ${chalk.magenta(serverName)} server`
    ).start();

    try {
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
      spinner.succeed(
        `${chalk.green("✓")} Connected to ${chalk.magenta(
          serverName
        )} (${chalk.cyan(tools.length)} tools available)`
      );
    } catch (error) {
      if (error instanceof z.ZodError) {
        spinner.fail(
          `${chalk.red("✗")} Invalid configuration for ${chalk.magenta(
            serverName
          )} server`
        );
        console.error(chalk.red("Configuration errors:"), error.errors);
      } else {
        spinner.fail(
          `${chalk.red("✗")} Failed to connect to ${chalk.magenta(
            serverName
          )} server`
        );
        console.error(chalk.red("Connection error:"), error);
      }
    }
  }

  return { serverClients, allTools };
}

function isEmbeddingModel(modelName: string): boolean {
  const embeddingKeywords = ["embed"];
  const lowerName = modelName.toLowerCase();
  return embeddingKeywords.some((keyword) => lowerName.includes(keyword));
}

async function listOllamaModels(): Promise<string[]> {
  const spinner = ora("Fetching available Ollama models...").start();

  try {
    const response = await fetch("http://localhost:11434/api/tags");
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    const data = (await response.json()) as {
      models?: Array<{ name: string }>;
    };
    const allModels = data.models?.map((model) => model.name) || [];

    // Filter out embedding models
    const chatModels = allModels.filter((model) => !isEmbeddingModel(model));
    const filteredCount = allModels.length - chatModels.length;

    if (filteredCount > 0) {
      spinner.succeed(
        `Found ${chalk.cyan(
          chatModels.length
        )} chat models (filtered out ${chalk.yellow(
          filteredCount
        )} embedding models)`
      );
    } else {
      spinner.succeed(
        `Found ${chalk.cyan(chatModels.length)} available models`
      );
    }

    return chatModels;
  } catch (error) {
    spinner.fail("Failed to fetch Ollama models");

    if (error instanceof Error && error.message.includes("ECONNREFUSED")) {
      console.error(
        chalk.red(
          "❌ Cannot connect to Ollama. Please ensure Ollama is running on localhost:11434"
        )
      );
    } else {
      console.error(chalk.red("❌ Error fetching models:"), error);
    }

    return [];
  }
}

async function selectModel(): Promise<string> {
  const models = await listOllamaModels();

  if (models.length === 0) {
    console.log(
      chalk.yellow(
        "⚠️  No models found. You can still enter a model name manually."
      )
    );

    const { manualModel } = await inquirer.prompt([
      {
        type: "input",
        name: "manualModel",
        message: "Enter model name:",
        validate: (input: string) => {
          if (!input.trim()) {
            return "Please enter a model name.";
          }
          return true;
        },
      },
    ]);

    return manualModel.trim();
  }

  // Add option to enter custom model
  const choices = [
    ...models.map((model) => ({
      name: `${chalk.cyan(model)} ${chalk.dim("(available)")}`,
      value: model,
    })),
    new inquirer.Separator(),
    {
      name: chalk.yellow("Enter custom model name"),
      value: "__custom__",
    },
  ];

  const { selectedModel } = await inquirer.prompt([
    {
      type: "list",
      name: "selectedModel",
      message: "Select an Ollama model:",
      choices,
      pageSize: 10,
    },
  ]);

  if (selectedModel === "__custom__") {
    const { customModel } = await inquirer.prompt([
      {
        type: "input",
        name: "customModel",
        message: "Enter custom model name:",
        validate: (input: string) => {
          if (!input.trim()) {
            return "Please enter a model name.";
          }
          return true;
        },
      },
    ]);

    return customModel.trim();
  }

  return selectedModel;
}

function displayWelcomeBanner() {
  const title = figlet.textSync("Ollama CLI", {
    font: "ANSI Shadow",
    horizontalLayout: "default",
    verticalLayout: "default",
  });

  console.log(rainbow(title));
  console.log(
    boxen(
      chalk.bold.cyan("🤖 Multi-Server MCP Client\n") +
        chalk.gray("Connect to multiple Model Context Protocol servers\n") +
        chalk.yellow('Type "help" for available commands or "exit" to quit'),
      {
        padding: 1,
        margin: 1,
        borderStyle: "round",
        borderColor: "cyan",
      }
    )
  );
}

function displayToolsSummary(
  toolMapping: Map<string, EnhancedTool>,
  serverClients: ServerClient[]
) {
  const serverStats = serverClients.map((sc) => {
    const serverTools = Array.from(toolMapping.values()).filter(
      (t) => t.serverName === sc.serverName
    );
    return `${chalk.magenta(sc.serverName)}: ${chalk.cyan(
      serverTools.length
    )} tools`;
  });

  console.log(
    boxen(
      chalk.bold.green("🛠️  Available Tools Summary\n\n") +
        serverStats.join("\n") +
        "\n\n" +
        chalk.dim('Use "list-tools" to see all available tools'),
      {
        padding: 1,
        margin: 1,
        borderStyle: "round",
        borderColor: "green",
      }
    )
  );
}

async function handleSpecialCommands(
  input: string,
  toolMapping: Map<string, EnhancedTool>
): Promise<boolean> {
  const trimmedInput = input.trim().toLowerCase();

  switch (trimmedInput) {
    case "help":
      console.log(
        boxen(
          chalk.bold.blue("📚 Available Commands\n\n") +
            chalk.cyan("help") +
            chalk.dim(" - Show this help message\n") +
            chalk.cyan("list-tools") +
            chalk.dim(" - List all available tools\n") +
            chalk.cyan("exit") +
            chalk.dim(" - Exit the application\n") +
            chalk.cyan("clear") +
            chalk.dim(" - Clear the conversation history"),
          {
            padding: 1,
            margin: 1,
            borderStyle: "round",
            borderColor: "blue",
          }
        )
      );
      return true;

    case "list-tools":
      const toolsByServer = new Map<string, EnhancedTool[]>();

      for (const tool of toolMapping.values()) {
        if (!toolsByServer.has(tool.serverName)) {
          toolsByServer.set(tool.serverName, []);
        }
        toolsByServer.get(tool.serverName)!.push(tool);
      }

      let toolsOutput = chalk.bold.green("🔧 Available Tools\n\n");

      for (const [serverName, tools] of toolsByServer) {
        toolsOutput += chalk.bold.magenta(`${serverName}:\n`);
        tools.forEach((tool) => {
          const displayName =
            tool.name !== tool.originalName
              ? `${chalk.cyan(tool.name)} ${chalk.dim(
                  `(${tool.originalName})`
                )}`
              : chalk.cyan(tool.name);
          toolsOutput += `  • ${displayName} - ${
            tool.description || "No description"
          }\n`;
        });
        toolsOutput += "\n";
      }

      console.log(
        boxen(toolsOutput.trim(), {
          padding: 1,
          margin: 1,
          borderStyle: "round",
          borderColor: "green",
        })
      );
      return true;

    case "clear":
      messages.length = 0;
      console.log(chalk.green("✓ Conversation history cleared"));
      return true;

    case "exit":
      console.log(chalk.yellow("👋 Goodbye!"));
      process.exit(0);

    default:
      return false;
  }
}

async function main() {
  displayWelcomeBanner();

  // Select Ollama model
  console.log(chalk.cyan("🤖 Model Selection\n"));
  const selectedModel = await selectModel();
  console.log(
    boxen(chalk.bold.green(`Selected Model: ${chalk.cyan(selectedModel)}`), {
      padding: 1,
      margin: 1,
      borderStyle: "round",
      borderColor: "green",
    })
  );

  // Validate the entire servers configuration
  try {
    ServersConfigSchema.parse(servers);
  } catch (error) {
    if (error instanceof z.ZodError) {
      console.error(
        chalk.red("❌ Invalid servers configuration:"),
        error.errors
      );
      process.exit(1);
    }
  }

  // Connect to all configured servers
  const { serverClients, allTools } = await connectToServers(
    servers.mcpServers
  );

  if (serverClients.length === 0) {
    console.error(
      chalk.red("❌ No servers connected successfully. Exiting...")
    );
    process.exit(1);
  }

  // Map all tools from all servers to AI tools
  const { aiTools, toolMapping } = mapMcpToolsToAiTools(
    serverClients,
    allTools
  );

  displayToolsSummary(toolMapping, serverClients);

  // Add graceful shutdown handling
  process.on("SIGINT", () => {
    console.log(chalk.yellow("\n👋 Gracefully shutting down..."));
    process.exit(0);
  });

  while (true) {
    try {
      const { userInput } = await inquirer.prompt([
        {
          type: "input",
          name: "userInput",
          message: chalk.blue("You:"),
          validate: (input: string) => {
            if (!input.trim()) {
              return "Please enter a message.";
            }
            return true;
          },
        },
      ]);

      // Handle special commands
      if (await handleSpecialCommands(userInput, toolMapping)) {
        continue;
      }

      messages.push({ role: "user", content: userInput });

      const result = streamText({
        model: ollama(selectedModel),
        providerOptions: { ollama: { think: true } },
        messages,
        tools: aiTools,
        stopWhen: stepCountIs(5),
        onStepFinish: async ({ toolResults }) => {
          if (toolResults.length) {
            console.log(
              boxen(
                chalk.bold.green("🔧 Tool Results:\n\n") +
                  JSON.stringify(toolResults, null, 2),
                {
                  padding: 1,
                  margin: 1,
                  borderStyle: "round",
                  borderColor: "green",
                }
              )
            );
          }
        },
      });

      let fullResponse = "";
      process.stdout.write(chalk.green("\nAssistant: "));

      const responseSpinner = ora("Thinking...").start();
      let hasContent = false;

      for await (const delta of result.textStream) {
        if (!hasContent) {
          responseSpinner.stop();
          hasContent = true;
        }
        fullResponse += delta;
        process.stdout.write(delta);
      }

      if (!hasContent) {
        responseSpinner.stop();
      }

      process.stdout.write("\n\n");
      messages.push({ role: "assistant", content: fullResponse });
    } catch (error) {
      console.error(chalk.red("❌ An error occurred:"), error);
      console.log(
        chalk.yellow(
          '💡 Try typing "help" for available commands or "exit" to quit.'
        )
      );
    }
  }
}

main().catch(console.error);
