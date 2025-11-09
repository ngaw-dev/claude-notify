#!/usr/bin/env node

import { promises as fs } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { spawn } from "child_process";
import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";
import "dotenv/config";

const fetchFn = globalThis.fetch;
if (typeof fetchFn !== "function") {
  console.error("This script requires Node.js 18+ with the built-in fetch API.");
  process.exit(1);
}

const DEFAULT_VOICE_ID = "TBOfzDtKXd4xe99dA83Z";
const DEFAULT_MODEL_ID = "eleven_multilingual_v2";
const DEFAULT_ENHANCE_MODEL = "gemma3n:latest";
const OLLAMA_URL = "http://localhost:11434";

const NOTIFICATIONS = {
  notify: [
    "Your attention is requested.",
    "Awaiting your input.",
    "Ready for your next command.",
    "Please provide your instructions.",
    "System is waiting for input.",
    "Ready and listening.",
    "Input is now required.",
    "Proceed with your command.",
    "System is on standby.",
    "Tell me what to do.",
  ],
  stop: [
    "The process has been stopped.",
    "Ceasing current operation.",
    "The operation is now complete.",
    "Successfully stopped the task.",
    "Process has been terminated.",
    "Halting the current process.",
    "The operation was cancelled.",
    "The requested task has stopped.",
    "The process has ended.",
    "Stopping sequence complete.",
  ],
  subagent_stop: [
    "Sub-agent has ceased operation.",
    "The sub-agent is now terminated.",
    "Assistant has been deactivated.",
    "Helper process is now stopped.",
    "The subprocess has concluded.",
    "AI assistant is now offline.",
    "The helper module is done.",
    "Subprocess has finished its task.",
    "The assistant has been terminated.",
    "Helper process has been terminated.",
  ],
};

function buildTimeoutSignal(ms) {
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    return AbortSignal.timeout(ms);
  }

  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

async function runCommand(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`${command} exited with code ${code}`));
      }
    });
  });
}

function getRandomNotificationText(type) {
  const messages = NOTIFICATIONS[type];
  if (!messages || !messages.length) {
    return null;
  }
  const index = Math.floor(Math.random() * messages.length);
  return messages[index];
}

function listNotifications() {
  console.log("Available notification types:\n");
  for (const [key, messages] of Object.entries(NOTIFICATIONS)) {
    console.log(`  ${key}:`);
    messages.slice(0, 3).forEach((message) => console.log(`    • ${message}`));
    if (messages.length > 3) {
      console.log(`    • ... and ${messages.length - 3} more`);
    }
    console.log();
  }
}

class NotificationTTSEleven {
  constructor({
    voiceId = DEFAULT_VOICE_ID,
    modelId = DEFAULT_MODEL_ID,
    ollamaUrl = OLLAMA_URL,
    enhanceModel = DEFAULT_ENHANCE_MODEL,
    debug = false,
  } = {}) {
    this.voiceId = voiceId;
    this.modelId = modelId;
    this.ollamaUrl = ollamaUrl;
    this.enhanceModel = enhanceModel;
    this.debug = debug;

    const apiKey = process.env.ELEVEN_LABS;
    if (!apiKey) {
      throw new Error("ELEVEN_LABS environment variable is not set.");
    }

    this.client = new ElevenLabsClient({ apiKey });
  }

  log(message) {
    if (this.debug) {
      console.log(message);
    }
  }

  async checkOllama() {
    try {
      this.log(`Checking Ollama at ${this.ollamaUrl}`);
      const response = await fetchFn(`${this.ollamaUrl}/api/tags`, {
        signal: buildTimeoutSignal(2000),
      });
      return response.ok;
    } catch (error) {
      this.log(`Ollama check failed: ${error.message}`);
      return false;
    }
  }

  async enhanceTextWithOllama(text) {
    try {
      const prompt = `Please improve this text for text-to-speech conversion. Make it clearer, more natural, and concise with punctuation.

Original: "${text}"

Improved version:`;

      const payload = {
        model: this.enhanceModel,
        prompt,
        stream: false,
        options: {
          temperature: 0.3,
          top_p: 0.9,
          max_tokens: 200,
        },
      };

      const response = await fetchFn(`${this.ollamaUrl}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: buildTimeoutSignal(10000),
      });

      if (!response.ok) {
        return text;
      }

      const data = await response.json();
      const enhanced = (data.response || "").trim().replace(/^["']|["']$/g, "");
      return enhanced || text;
    } catch (error) {
      this.log(`Enhancement failed: ${error.message}`);
      return text;
    }
  }

  async synthesizeText(text) {
    this.log(
      `Generating audio with voiceId=${this.voiceId}, modelId=${this.modelId}`
    );
    const audio = await this.client.textToSpeech.convert(this.voiceId, {
      text,
      modelId: this.modelId,
      outputFormat: "mp3_44100_128",
    });

    const reader = audio.getReader();
    const chunks = [];
    let total = 0;

    // eslint-disable-next-line no-constant-condition
    while (true) {
      // eslint-disable-next-line no-await-in-loop
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (value) {
        chunks.push(Buffer.from(value));
        total += value.length;
      }
    }

    this.log(`Received ${total} bytes of audio data`);
    return Buffer.concat(chunks);
  }

  async playAudioBuffer(buffer) {
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const tempFile = join(tmpdir(), `notify_tts_eleven_${timestamp}.mp3`);
    await fs.writeFile(tempFile, buffer);

    const platform = process.platform;
    const attempts = [];

    if (platform === "darwin") {
      attempts.push(["afplay", tempFile], ["ffplay", "-nodisp", "-autoexit", tempFile]);
    } else if (platform === "win32") {
      attempts.push([
        "powershell",
        "-Command",
        `Start-Process -FilePath '${tempFile.replace(/'/g, "''")}'`,
      ]);
    } else {
      attempts.push(["mpg123", tempFile], ["aplay", tempFile], ["ffplay", "-nodisp", "-autoexit", tempFile]);
    }

    let lastError;
    for (const [command, ...args] of attempts) {
      try {
        // eslint-disable-next-line no-await-in-loop
        await runCommand(command, args);
        await fs.unlink(tempFile).catch(() => {});
        return;
      } catch (error) {
        lastError = error;
      }
    }

    await fs.unlink(tempFile).catch(() => {});
    if (lastError) {
      throw lastError;
    }
  }

  async speak(text) {
    const audioBuffer = await this.synthesizeText(text);
    await this.playAudioBuffer(audioBuffer);
  }
}

function showHelp() {
  console.log(`Notification TTS (ElevenLabs)

Usage:
  node notify-tts-eleven.js notify
  node notify-tts-eleven.js stop --enhance

Options:
  --enhance           Enhance text via Ollama
  --voice-id <id>     ElevenLabs voice ID (default: ${DEFAULT_VOICE_ID})
  --model-id <id>     ElevenLabs model ID (default: ${DEFAULT_MODEL_ID})
  --list              List notification types
  --debug             Enable verbose logging
  -h, --help          Show this help message
`);
}

function parseArgs(argv) {
  if (!argv.length || argv.includes("--help") || argv.includes("-h")) {
    return { showHelp: true };
  }

  const options = {
    enhance: false,
    voiceId: DEFAULT_VOICE_ID,
    modelId: DEFAULT_MODEL_ID,
    list: false,
    debug: false,
  };

  let notificationType = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--enhance") {
      options.enhance = true;
    } else if (arg === "--voice-id") {
      if (i + 1 >= argv.length) {
        throw new Error("Missing value for --voice-id");
      }
      options.voiceId = argv[++i];
    } else if (arg.startsWith("--voice-id=")) {
      options.voiceId = arg.split("=", 2)[1];
    } else if (arg === "--model-id") {
      if (i + 1 >= argv.length) {
        throw new Error("Missing value for --model-id");
      }
      options.modelId = argv[++i];
    } else if (arg.startsWith("--model-id=")) {
      options.modelId = arg.split("=", 2)[1];
    } else if (arg === "--list") {
      options.list = true;
    } else if (arg === "--debug") {
      options.debug = true;
    } else if (arg.startsWith("--")) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      notificationType = arg;
    }
  }

  return { notificationType, options };
}

async function main() {
  let parsed;
  try {
    parsed = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`Error: ${error.message}`);
    console.error("Use --help for usage information.");
    process.exit(1);
  }

  if (parsed.showHelp) {
    showHelp();
    return;
  }

  const { notificationType, options } = parsed;

  if (options.list) {
    listNotifications();
    return;
  }

  if (!notificationType) {
    console.error("No notification type provided. Use --list to see options.");
    process.exit(1);
  }

  if (!NOTIFICATIONS[notificationType]) {
    console.error(`Unknown notification type: ${notificationType}`);
    process.exit(1);
  }

  let tts;
  try {
    tts = new NotificationTTSEleven({
      voiceId: options.voiceId,
      modelId: options.modelId,
      debug: options.debug,
    });
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }

  let notificationText = getRandomNotificationText(notificationType);
  if (!notificationText) {
    console.error("No notification text available.");
    process.exit(1);
  }

  if (options.enhance) {
    const available = await tts.checkOllama();
    if (!available) {
      console.warn("Warning: Cannot reach Ollama. Continuing without enhancement.");
    } else {
      notificationText = await tts.enhanceTextWithOllama(notificationText);
    }
  }

  try {
    await tts.speak(notificationText);
  } catch (error) {
    console.error(`Failed to play notification: ${error.message}`);
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(`Unexpected error: ${error.message}`);
    process.exit(1);
  });
}

export default NotificationTTSEleven;
