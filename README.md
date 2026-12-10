# FlootyTypst

A research-focused Typst editor built on the FlootyCore architecture.

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                         FlootyTypst                        │
│                   (WebUI Frontend)                         │
│  ┌──────────────────┐  ┌─────────────┐  ┌─────────────────┐ │
│  │   Typst Editor   │  │ PDF Preview │  │  Chat Assistant │ │
│  │  (CodeMirror/CM6)│  │  (Base64)   │  │    (WebSocket)  │ │
│  └──────────────────┘  └─────────────┘  └─────────────────┘ │
│                                                              │
│  ┌──────────┐ ┌──────────┐ ┌──────────────┐ ┌───────────┐  │
│  │ Document │ │  Typst   │ │   Research   │ │  Project  │  │
│  │   State  │ │ Compiler │ │   Projects   │ │ Management│  │
│  └──────────┘ └──────────┘ └──────────────┘ └───────────┘  │
└─────────────────────────────────────────────────────────────┘
                              │ WebSocket
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                        FlootyCore                          │
│                   (WebSocket Server)                         │
│  ┌────────────┐  ┌──────────────┐  ┌─────────────────────┐ │
│  │  Sessions  │  │   Providers  │  │    Protocol Layer   │ │
│  │  Manager   │  │ (Ollama/etc) │  │ (Requests/Responses)│ │
│  └────────────┘  └──────────────┘  └─────────────────────┘ │
└─────────────────────────────────────────────────────────────┘
```

## Key Differences from FlootyTypstEditor (Old)

| Aspect | FlootyTypstEditor (Old) | FlootyTypst (New) |
|--------|---------------------------|-------------------|
| **Architecture** | Monolithic, owns WebSocket server | Client-only, connects to FlootyCore |
| **Sessions** | Built-in session management | Delegated to FlootyCore |
| **Protocol** | Custom protocol handling | Standard FlootyWebSockets |
| **Chat** | Direct LLM integration | Via FlootyCore streaming |
| **UI** | WebUI with custom handlers | WebUI with protocol messages |
| **Coupling** | High coupling between parts | Clean frontend/backend split |

## Features

### Document Editing
- **Typst Editor**: Full syntax highlighting for Typst documents
- **Auto-save**: Configurable auto-save with debouncing
- **Project Management**: Create/open research projects with templates
- **File Browser**: Workspace file navigation

### PDF Compilation
- **Live Preview**: Auto-compile on document changes
- **Error Display**: Compilation errors shown inline
- **Zoom Controls**: Adjustable zoom for PDF preview
- **Caching**: PDF cache for identical source (hash-based)

### AI Chat Integration
- **Slash Commands**: `/expand`, `/simplify`, `/academic`, `/cite`, `/proofread`
- **Contextual Help**: AI suggestions based on selection
- **Streaming**: Real-time response streaming via FlootyCore
- **Session Management**: Multiple chat sessions per project

### Research Features
- **Citation Management**: Track and insert citations
- **Templates**: Built-in academic templates
- **Diff View**: Show changes before applying
- **Workspace Sync**: Monitor file changes

## Installation

### As a Julia App (Recommended)

```bash
# Install from the package directory
julia -e 'using Pkg; Pkg.Apps.add("FlootyTypst")'

# Or in Pkg REPL mode:
# pkg> app add FlootyTypst

# Then run directly:
flooty-typst
```

The app will be installed to `~/.julia/bin/flooty-typst`. Make sure this directory is in your PATH.

### As a Development Package

```bash
cd ~/.julia/dev/FlootyTypst
julia --project=. -e 'using FlootyTypst; FlootyTypst.main()'
```

## Usage

### Run with existing FlootyCore
```bash
flooty-typst
```

### Run with embedded FlootyCore (dev mode)
```bash
flooty-typst --dev
```

### Available Options
```
flooty-typst [options]

Options:
  --host HOST    FlootyCore host (default: localhost)
  --port PORT    FlootyCore port (default: 8081)
  --dev          Start FlootyCore server locally
  --use-chrome   Use Chrome browser instead of embedded
  --help, -h     Show help

Examples:
  flooty-typst                           # Connect to localhost:8081
  flooty-typst --dev                     # Start with embedded server
  flooty-typst --use-chrome              # Use Chrome instead of WebUI
  flooty-typst --host 192.168.1.100 --port 9000
```

### Development Mode (without installing)
```bash
julia --project=. -e 'using FlootyTypst; FlootyTypst.main()' -- --dev

# Or as module
julia -m FlootyTypst --dev --use-chrome
```

## File Structure

```
FlootyTypst/
├── src/
│   ├── FlootyTypst.jl      # Main module
│   ├── types.jl            # Extended state for editor
│   ├── protocol.jl         # Message handlers (FlootyCore protocol)
│   ├── actions.jl          # User actions (send requests)
│   ├── app.jl             # WebUI setup and JS bindings
│   └── typst_compiler.jl  # PDF compilation wrapper
├── assets/
│   └── index.html        # WebUI frontend
└── Project.toml
```

## Configuration

The editor follows the same pattern as FlootyApp:

- Connects to FlootyCore via WebSocket (default: localhost:8081)
- Uses standard FlootyWebSockets protocol messages
- Supports all FlootyCore providers (Ollama, OpenAI, Chutes, etc.)
- Theme settings similar to FlootyApp

## Development

### Adding Slash Commands

Edit `types.jl`:
```julia
const SLASH_COMMANDS = [
    Dict("command" => "/mycommand", "description" => "My command", "icon" => "🔧"),
    # ...
]
```

Then handle in `process_slash_command`.

### Adding PDF Features

The compiler module provides:
- `compile_typst_to_pdf()`: Synchronous compilation
- `compile_typst_streaming()`: Compilation with progress
- `clear_pdf_cache()`: Clear cache
- `save_pdf_to_file()`: Save to disk

## Dependencies

- **FlootyCore**: WebSocket server, session management
- **FlootyWebSockets**: Protocol layer
- **FlootyAbstract**: Base types and interfaces
- **WebUI**: Desktop web browser embedding
- **IOCapture**: Capturing compilation output
- **Base64**: PDF encoding for browser display

## License

MIT
