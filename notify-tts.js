#!/usr/bin/env node

import { promises as fs } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { spawn } from "child_process";

const fetchFn = globalThis.fetch;
if (typeof fetchFn !== "function") {
  console.error("This script requires Node.js 18+ with the built-in fetch API.");
  process.exit(1);
}

const DEFAULT_MODEL = "gemma3n:latest";
const DEFAULT_LANGUAGE = "en";
const OLLAMA_URL = "http://localhost:11434";
const GOOGLE_TTS_LIMIT = 200;
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36";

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

function chunkText(input, limit = GOOGLE_TTS_LIMIT) {
  const sanitized = input.replace(/\s+/g, " ").trim();
  if (!sanitized) {
    return [];
  }

  const words = sanitized.split(" ");
  const chunks = [];
  let current = "";

  for (const word of words) {
    if (!current.length) {
      if (word.length <= limit) {
        current = word;
        continue;
      }

      for (let i = 0; i < word.length; i += limit) {
        chunks.push(word.slice(i, i + limit));
      }
      continue;
    }

    if (`${current} ${word}`.length <= limit) {
      current = `${current} ${word}`;
      continue;
    }

    chunks.push(current);
    if (word.length <= limit) {
      current = word;
    } else {
      for (let i = 0; i < word.length; i += limit) {
        const piece = word.slice(i, i + limit);
        if (piece.length === limit) {
          chunks.push(piece);
        } else {
          current = piece;
        }
      }
    }
  }

  if (current.length) {
    chunks.push(current);
  }

  return chunks;
}

function showHelp() {
  console.log(`Notification Text-to-Speech (Node.js)

Usage:
  node notify-tts.js notify
  node notify-tts.js stop --enhance
  node notify-tts.js subagent_stop --language en --slow

Options:
  --enhance           Enhance text via Ollama before TTS
  --language <code>   Language code (default: en)
  --model <name>      Ollama model (default: gemma3n:latest)
  --slow              Use slower speech rate
  --list              List notification types and examples
  -h, --help          Show this help message
`);
}

function parseArgs(argv) {
  if (!argv.length || argv.includes("--help") || argv.includes("-h")) {
    return { showHelp: true };
  }

  const options = {
    enhance: false,
    language: DEFAULT_LANGUAGE,
    model: DEFAULT_MODEL,
    slow: false,
    list: false,
  };

  let notificationType = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === "--enhance") {
      options.enhance = true;
      continue;
    }
    if (arg === "--language") {
      if (i + 1 >= argv.length) {
        throw new Error("Missing value for --language");
      }
      options.language = argv[i + 1].toLowerCase();
      i += 1;
      continue;
    }
    if (arg.startsWith("--language=")) {
      options.language = arg.split("=", 2)[1].toLowerCase();
      continue;
    }
    if (arg === "--model") {
      if (i + 1 >= argv.length) {
        throw new Error("Missing value for --model");
      }
      options.model = argv[i + 1];
      i += 1;
      continue;
    }
    if (arg.startsWith("--model=")) {
      options.model = arg.split("=", 2)[1];
      continue;
    }
    if (arg === "--slow") {
      options.slow = true;
      continue;
    }
    if (arg === "--list") {
      options.list = true;
      continue;
    }
    if (arg.startsWith("--")) {
      throw new Error(`Unknown option: ${arg}`);
    }

    notificationType = arg;
  }

  return { notificationType, options };
}

function getRandomNotificationText(notificationType) {
  const messages = NOTIFICATIONS[notificationType];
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
    messages.slice(0, 3).forEach((message) => {
      console.log(`    • ${message}`);
    });
    if (messages.length > 3) {
      console.log(`    • ... and ${messages.length - 3} more`);
    }
    console.log();
  }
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

class NotificationTTS {
  constructor({ model = DEFAULT_MODEL, ollamaUrl = OLLAMA_URL } = {}) {
    this.model = model;
    this.ollamaUrl = ollamaUrl;
  }

  async checkOllama() {
    try {
      const response = await fetchFn(`${this.ollamaUrl}/api/tags`, {
        signal: buildTimeoutSignal(2000),
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  async enhanceTextWithOllama(text) {
    try {
      const prompt = `Please improve this text for text-to-speech conversion. Make it clear, natural, and concise with proper punctuation.

Original: "${text}"

Improved version:`;

      const payload = {
        model: this.model,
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
    } catch {
      return text;
    }
  }

  async fetchTtsChunk(chunk, language, slow) {
    const params = new URLSearchParams({
      ie: "UTF-8",
      tl: language,
      client: "tw-ob",
      q: chunk,
      textlen: String(chunk.length),
    });

    if (slow) {
      params.set("ttsspeed", "0.24");
    }

    const response = await fetchFn(
      `https://translate.googleapis.com/translate_tts?${params.toString()}`,
      {
        headers: {
          "User-Agent": USER_AGENT,
          Referer: "https://translate.google.com/",
        },
        signal: buildTimeoutSignal(10000),
      }
    );

    if (!response.ok) {
      throw new Error(`TTS request failed with status ${response.status}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  async textToSpeech(text, { language = DEFAULT_LANGUAGE, slow = false } = {}) {
    const chunks = chunkText(text);
    if (!chunks.length) {
      throw new Error("Notification text is empty after trimming.");
    }

    const buffers = [];
    for (const chunk of chunks) {
      // eslint-disable-next-line no-await-in-loop
      const audioChunk = await this.fetchTtsChunk(chunk, language, slow);
      buffers.push(audioChunk);
    }

    const audioBuffer = Buffer.concat(buffers);
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const tempFile = join(tmpdir(), `notify_tts_${timestamp}.mp3`);
    await fs.writeFile(tempFile, audioBuffer);
    return tempFile;
  }

  async playAudio(filePath) {
    const platform = process.platform;
    const attempts = [];

    if (platform === "darwin") {
      attempts.push(["afplay", filePath], ["ffplay", "-nodisp", "-autoexit", filePath]);
    } else if (platform === "win32") {
      attempts.push([
        "powershell",
        "-Command",
        `Start-Process -FilePath '${filePath.replace(/'/g, "''")}'`,
      ]);
    } else {
      attempts.push(["mpg123", filePath], ["aplay", filePath], ["ffplay", "-nodisp", "-autoexit", filePath]);
    }

    let lastError;
    for (const [command, ...args] of attempts) {
      try {
        // eslint-disable-next-line no-await-in-loop
        await runCommand(command, args);
        return;
      } catch (error) {
        lastError = error;
      }
    }

    if (lastError) {
      throw lastError;
    }
  }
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

  const tts = new NotificationTTS({ model: options.model });
  let notificationText = getRandomNotificationText(notificationType);
  if (!notificationText) {
    console.error("No notification text available.");
    process.exit(1);
  }

  if (options.enhance) {
    const available = await tts.checkOllama();
    if (!available) {
      console.warn("Warning: Cannot reach Ollama. Continuing without enhancement.");
      options.enhance = false;
    }
  }

  if (options.enhance) {
    const enhanced = await tts.enhanceTextWithOllama(notificationText);
    if (enhanced && enhanced !== notificationText) {
      notificationText = enhanced;
    }
  }

  let audioFile;
  try {
    audioFile = await tts.textToSpeech(notificationText, {
      language: options.language,
      slow: options.slow,
    });
  } catch (error) {
    console.error(`Failed to generate audio: ${error.message}`);
    process.exit(1);
  }

  try {
    await tts.playAudio(audioFile);
  } catch (error) {
    console.warn(`Unable to play audio automatically: ${error.message}`);
    console.warn(`Audio saved at ${audioFile}`);
    return;
  }

  await fs.unlink(audioFile).catch(() => {});
}

main().catch((error) => {
  console.error(`Unexpected error: ${error.message}`);
  process.exit(1);
});
