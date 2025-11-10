# Claude Speech Notifications

A Node.js text-to-speech notification system with multiple TTS backends and AI-powered text enhancement.

## Overview

This project provides three main utilities for generating spoken notifications:

1. **notify-tts.js** - Basic notification TTS using Google Translate TTS
2. **notify-tts-eleven.js** - Enhanced notifications using ElevenLabs API
3. **quick-tts.js** - Quick TTS for arbitrary text

## Features

- 🗣️ **Multiple TTS Backends**: Google Translate TTS and ElevenLabs
- 🤖 **AI Text Enhancement**: Optional text improvement via Ollama
- 🔊 **Cross-platform Audio**: Support for macOS, Windows, and Linux
- 📢 **Pre-defined Notifications**: Built-in notification messages
- ⚙️ **Configurable**: Customizable voice models, languages, and speech rates
- 💾 **Save Options**: Save generated audio to files

## Prerequisites

- Node.js 18+ (with built-in fetch API)
- For ElevenLabs version: Valid ElevenLabs API key
- For text enhancement: Running Ollama instance (optional)
- Audio playback tools (platform-specific):
  - macOS: `afplay` or `ffplay`
  - Linux: `mpg123`, `aplay`, or `ffplay`
  - Windows: PowerShell (built-in)

## Installation

```bash
# Install dependencies
npm install
# or
yarn install
# or
pnpm install
```

### ElevenLabs Setup

Create a `.env` file with your ElevenLabs API key:

```env
ELEVEN_LABS=your_elevenlabs_api_key_here
```

## Usage

### Basic Notifications (Google TTS)

```bash
# Play a random notification
node notify-tts.js notify

# Play a stop notification with enhanced text
node notify-tts.js stop --enhance

# Play sub-agent stop notification in Spanish, slower
node notify-tts.js subagent_stop --language es --slow

# List available notification types
node notify-tts.js --list
```

### Enhanced Notifications (ElevenLabs)

```bash
# Play notification with premium voice
node notify-tts-eleven.js notify

# Enhanced notification with custom voice
node notify-tts-eleven.js stop --enhance --voice-id JBFqnCBsd6RMkjVDRZzb

# Debug mode with verbose logging
node notify-tts-eleven.js notify --debug
```

### Quick Text-to-Speech

```bash
# Convert text to speech immediately
node quick-tts.js "Hello there, how are you?"

# Enhanced text with AI improvement
node quick-tts.js "Improve this text" --enhance

# Save audio to file
node quick-tts.js "Save this message" --save custom-notification.mp3

# Generate audio without playing
node quick-tts.js "Background audio" --no-play --save background.mp3
```

## Notification Types

The system includes three categories of notifications:

### `notify`
- "Your attention is requested."
- "Awaiting your input."
- "Ready for your next command."
- ...and more

### `stop`
- "The process has been stopped."
- "Ceasing current operation."
- "The operation is now complete."
- ...and more

### `subagent_stop`
- "Sub-agent has ceased operation."
- "The sub-agent is now terminated."
- "Assistant has been deactivated."
- ...and more

## Options

### Common Options

| Option | Description | Default |
|--------|-------------|---------|
| `--enhance` | Enhance text via Ollama before TTS | `false` |
| `--help`, `-h` | Show help message | - |
| `--list` | List notification types | - |

### notify-tts.js Options

| Option | Description | Default |
|--------|-------------|---------|
| `--language <code>` | Language code | `en` |
| `--model <name>` | Ollama model for enhancement | `gemma3n:latest` |
| `--slow` | Use slower speech rate | `false` |

### notify-tts-eleven.js Options

| Option | Description | Default |
|--------|-------------|---------|
| `--voice-id <id>` | ElevenLabs voice ID | `TBOfzDtKXd4xe99dA83Z` |
| `--model-id <id>` | ElevenLabs model ID | `eleven_multilingual_v2` |
| `--debug` | Enable verbose logging | `false` |

### quick-tts.js Options

| Option | Description | Default |
|--------|-------------|---------|
| `--save <filename>` | Save audio to file | - |
| `--no-play` | Don't play audio after generation | `false` |
| `--language <code>` | Language code | `en` |
| `--model <name>` | Ollama model for enhancement | `gemma3n:latest` |
| `--slow` | Use slower speech rate | `false` |

## AI Text Enhancement

When `--enhance` is enabled, the system uses Ollama to improve text for speech synthesis:

- Adds proper punctuation
- Improves clarity and naturalness
- Makes text more concise
- Optimizes for TTS pronunciation

### Setup Ollama

1. [Install Ollama](https://ollama.ai/)
2. Pull a model: `ollama pull gemma2:latest`
3. Start Ollama service
4. Use with `--enhance` flag

## Examples

### Development Workflow
```bash
# Get notified when a build completes
node notify-tts.js notify --enhance

# Alert when a long process stops
node notify-tts-eleven.js stop --voice-id JBFqnCBsd6RMkjVDRZzb

# Custom message for CI/CD
node quick-tts.js "Deployment completed successfully" --save deploy-success.mp3
```

### Multi-language Support
```bash
# Spanish notification
node notify-tts.js notify --language es

# French enhanced notification
node quick-tts.js "Le processus est terminé" --enhance --language fr
```

## Voice Customization

### ElevenLabs Voice IDs
- `TBOfzDtKXd4xe99dA83Z` (default) - Male voice
- `JBFqnCBsd6RMkjVDRZzb` - Female voice
- Find more voices in your [ElevenLabs dashboard](https://elevenlabs.io/voice-library)

### Model IDs
- `eleven_multilingual_v2` (default) - Multilingual
- `eleven_turbo_v2` - Faster generation
- `eleven_flash_v2` - Low latency

## Environment Variables

```env
# ElevenLabs API key (required for ElevenLabs features)
ELEVEN_LABS=your_api_key_here

# Optional: Custom Ollama URL
OLLAMA_URL=http://localhost:11434
```

## Troubleshooting

### Common Issues

1. **"Cannot reach Ollama"**: Ensure Ollama is running and accessible
2. **"ELEVEN_LABS environment variable not set"**: Set up your API key in `.env`
3. **Audio playback fails**: Install platform-specific audio tools:
   - macOS: `brew install ffmpeg`
   - Linux: `sudo apt install mpg123` or `sudo apt install ffmpeg`
   - Windows: Uses built-in PowerShell

### Debug Mode

Use `--debug` flag with ElevenLabs version for verbose logging:

```bash
node notify-tts-eleven.js notify --debug
```

## Development

### Project Structure
```
├── notify-tts.js           # Basic notifications (Google TTS)
├── notify-tts-eleven.js    # Enhanced notifications (ElevenLabs)
├── quick-tts.js            # Quick TTS for any text
├── test.ts                 # ElevenLabs test script
├── package.json            # Dependencies and scripts
└── README.md               # This file
```

### Dependencies
- `@elevenlabs/elevenlabs-js` - ElevenLabs API client
- `dotenv` - Environment variable management

## License

MIT License - see LICENSE file for details.

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests if applicable
5. Submit a pull request

## Support

For issues and questions:
- Create an issue in this repository
- Check the troubleshooting section above
- Verify your setup meets all prerequisites