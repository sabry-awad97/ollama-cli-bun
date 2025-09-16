# 🤖 Ollama CLI - Multi-Server MCP Client

A beautiful, robust command-line interface for interacting with multiple Model Context Protocol (MCP) servers through Ollama. Features automatic tool conflict resolution, colorful UI, and comprehensive error handling.

![CLI Banner](https://img.shields.io/badge/CLI-Beautiful-rainbow)
![TypeScript](https://img.shields.io/badge/TypeScript-007ACC?logo=typescript&logoColor=white)
![Bun](https://img.shields.io/badge/Bun-000000?logo=bun&logoColor=white)
![Zod](https://img.shields.io/badge/Zod-3E67B1?logo=zod&logoColor=white)

## ✨ Features

- 🔗 **Multi-Server Support** - Connect to multiple MCP servers simultaneously
- 🎯 **Tool Conflict Resolution** - Automatic handling of duplicate tool names across servers
- 🤖 **Dynamic Model Selection** - Interactive selection from available Ollama models
- 🎨 **Beautiful Interface** - Colorful CLI with ASCII art, spinners, and bordered displays
- 🛡️ **Robust Error Handling** - Graceful handling of connection failures and runtime errors
- 📋 **Interactive Commands** - Built-in help, tool listing, and conversation management
- ⚡ **Real-time Feedback** - Loading spinners and status updates for all operations
- 🔧 **Type Safety** - Full TypeScript support with Zod schema validation
- 🎛️ **Configurable** - Easy server configuration with validation
- 🔍 **Smart Filtering** - Automatically filters out embedding models from selection

## 🚀 Quick Start

### Prerequisites

- [Bun](https://bun.com) runtime
- [Ollama](https://ollama.ai) installed and running
- MCP servers (e.g., `mcp-server-time`)

### Installation

1. **Clone and setup:**

   ```bash
   git clone <repository-url>
   cd ollama-cli-bun
   bun install
   ```

2. **Install MCP servers:**

   ```bash
   # Install time server
   cargo install mcp-server-time
   ```

3. **Configure servers** (see [Configuration](#-configuration))

4. **Run the CLI:**
   ```bash
   bun run index.ts
   ```

## 🎮 Usage

### Interactive Commands

Once running, you can use these built-in commands:

- `help` - Show available commands and usage information
- `list-tools` - Display all available tools organized by server
- `clear` - Clear conversation history
- `exit` - Gracefully exit the application

### Example Session

```
🤖 Multi-Server MCP Client
Connect to multiple Model Context Protocol servers
Type "help" for available commands or "exit" to quit

🤖 Model Selection

Fetching available Ollama models...
✓ Found 5 chat models (filtered out 2 embedding models)

? Select an Ollama model: (Use arrow keys)
❯ llama3.2:3b (available)
  qwen2.5:7b (available)
  mistral:7b (available)
  codellama:7b (available)
  phi3:mini (available)
  ──────────────
  Enter custom model name

Selected Model: llama3.2:3b

🔌 Connecting to MCP servers...
✓ Connected to time (3 tools available)

🛠️ Available Tools Summary
time: 3 tools

You: What time is it?
Assistant: I'll check the current time for you.

🔧 Tool Results:
{
  "content": [
    {
      "type": "text",
      "text": "Current time: 2025-09-16T21:41:59+03:00"
    }
  ]
}

The current time is 9:41:59 PM on September 16, 2025 (UTC+3).
```

## ⚙️ Configuration

### Server Configuration

Edit the `servers` object in `index.ts`:

```typescript
const servers: ServersConfig = {
  mcpServers: {
    time: {
      command: "mcp-server-time",
      args: [],
      env: {}, // Optional environment variables
    },
  },
};
```

### Configuration Schema

Each server configuration supports:

- `command` (required) - The MCP server executable command
- `args` (optional) - Array of command-line arguments
- `env` (optional) - Environment variables for the server

## 🔧 Tool Conflict Resolution

When multiple servers provide tools with the same name, the CLI automatically resolves conflicts:

1. **First occurrence** - Keeps original name (e.g., `get_time`)
2. **Subsequent conflicts** - Prefixed with server name (e.g., `weather_get_time`)
3. **Visual feedback** - Conflicts are displayed in a warning box during startup

Example conflict resolution:

```
⚠️ Tool Name Conflicts Resolved:

get_weather → weather_get_weather (from weather)
get_time → backup_get_time (from backup)
```

## 🤖 Model Selection

### Dynamic Model Discovery

- **Automatic Detection** - Fetches available models from Ollama API
- **Smart Filtering** - Automatically excludes embedding models (containing "embed")
- **Interactive Selection** - Beautiful dropdown interface with arrow key navigation
- **Custom Model Support** - Option to enter any model name manually
- **Visual Feedback** - Loading spinners and model count display

### Model Selection Flow

1. **API Query** - Connects to `localhost:11434/api/tags`
2. **Filter Models** - Removes embedding models from the list
3. **Interactive Prompt** - Shows available models with "(available)" indicator
4. **Confirmation** - Displays selected model in a bordered box
5. **Fallback Options** - Manual entry if no models found or custom model needed

## 🎨 UI Features

### Visual Elements

- **Rainbow ASCII Banner** - Eye-catching startup display
- **Model Selection Interface** - Interactive dropdown with filtering
- **Colored Status Messages** - Green (success), Red (error), Yellow (warning)
- **Loading Spinners** - Real-time feedback for connections and operations
- **Bordered Displays** - Clean, organized information presentation
- **Server Identification** - Tools are tagged with their source server

### Error Handling

- **Connection failures** - Individual server failures don't crash the app
- **Configuration errors** - Clear validation messages with specific issues
- **Runtime errors** - Graceful recovery with helpful suggestions
- **Graceful shutdown** - Clean exit with Ctrl+C
- **Ollama connectivity** - Clear messages if Ollama service is unavailable

## 📚 API Reference

### Key Functions

#### `connectToServers(serverConfig)`

Connects to all configured MCP servers with visual feedback.

#### `mapMcpToolsToAiTools(serverClients, allTools)`

Maps MCP tools to AI-compatible format with conflict resolution.

#### `createUniqueToolName(toolName, serverName, existingNames)`

Generates unique tool names to prevent conflicts.

#### `handleSpecialCommands(input, toolMapping)`

Processes built-in CLI commands (help, list-tools, etc.).

#### `listOllamaModels()`

Fetches available models from Ollama API and filters out embedding models.

#### `selectModel()`

Interactive model selection with dropdown interface and custom model support.

#### `isEmbeddingModel(modelName)`

Detects embedding models by checking for "embed" keyword in model names.

### Configuration Types

```typescript
interface ServerConfig {
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

interface ServersConfig {
  mcpServers: Record<string, ServerConfig>;
}
```

## 🛠️ Development

### Project Structure

```
ollama-cli-bun/
├── index.ts          # Main application file
├── package.json      # Dependencies and scripts
├── tsconfig.json     # TypeScript configuration
├── bun.lock         # Dependency lock file
└── README.md        # This file
```

### Dependencies

- **Runtime**: `bun` - Fast JavaScript runtime
- **AI**: `ai`, `ollama-ai-provider-v2` - AI SDK and Ollama provider
- **MCP**: `@modelcontextprotocol/sdk` - Model Context Protocol SDK
- **Validation**: `zod` - Schema validation
- **UI**: `chalk`, `boxen`, `figlet`, `gradient-string`, `ora` - CLI styling
- **Input**: `inquirer` - Interactive prompts

### Building

This project runs directly with Bun - no build step required:

```bash
bun run index.ts
```

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/amazing-feature`
3. Make your changes with proper TypeScript types
4. Test with multiple MCP servers
5. Commit with descriptive messages: `git commit -m 'Add amazing feature'`
6. Push to your branch: `git push origin feature/amazing-feature`
7. Open a Pull Request

## 📝 License

This project is open source. Please check the license file for details.

## 🙏 Acknowledgments

- [Model Context Protocol](https://modelcontextprotocol.io/) for the MCP specification
- [Ollama](https://ollama.ai) for the local AI runtime
- [Bun](https://bun.com) for the fast JavaScript runtime
- The open-source community for the excellent CLI libraries

---

**Made with ❤️ and TypeScript**
