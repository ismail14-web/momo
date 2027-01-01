# Momo

A little creature that lives on your desktop. Say **"Hey Momo"** and he flies over, opens a chat and answers from an AI model running on your own laptop.

![Momo](docs/preview.gif)

## Install (Windows 10/11, 64-bit)

1. Run `Momo-Setup-1.0.1.exe`. Windows may say "Windows protected your PC" because the app has no paid signing certificate: choose **More info > Run anyway**.
2. Open **LM Studio**, download a small model (Qwen3.5 4B, Q4_K_M), then go to the **Developer** tab and switch the server on.
3. Momo finds LM Studio by himself. Ollama works too, and so does any OpenAI-compatible address (Settings > My brain).

## What he does

- **Comes when called:** "Hey Momo", `Ctrl+Shift+Space`, or the tray icon. You can rename him, and teach him your accent in Settings.
- **Answers in text**, streamed as it is written, in the language you write in. You can stop, retry, copy and reopen old chats.
- **Lives his own life:** flies around, looks at your pointer, dances, naps when you are away. Pet him, drag him, throw him. Right-click for the menu.
- **Helps without the model:** "remind me in 20 minutes to...", "set a timer for 5 minutes", "remember that I...", "open YouTube", "search for...", "dance", "turn green", "bye".
- **Reads text files:** drop one on him and ask about it. Only text files for now, not PDF or Word.

## Privacy

His name is recognised on the laptop. Sound is checked in memory and thrown away, never recorded. Chats, reminders and memories are saved in `%APPDATA%\Momo`. His windows are blocked from the internet. He only talks to your model server, and opens your browser when you ask him to open or search something.

## For developers

```
npm install
npm start          run it
npm test           logic tests
npm run dist       build the Windows installer into dist/
node e2e/run.js chat|errors|voice|body|settings    drive the real app (needs Playwright)
```

| File | Job |
| --- | --- |
| `src/renderer/character.js` | How he looks: body, face, moods, colors |
| `src/renderer/brain.js` | How he moves and what he decides to do |
| `src/renderer/panel.js` | Chat, settings and welcome screens |
| `src/main/main.js` | Windows, tray, shortcut, routine |
| `src/main/chat.js`, `llm.js` | Conversations and the model connection |
| `src/main/intents.js` | Commands that work without the model |
| `src/main/personality.js` | What he says and how he talks |
| `src/main/wake-worker.js` | Hearing his name |

**Voice version next:** the speech engine that hears his name (sherpa-onnx) can also turn speech into text and text into speech. The natural places to add it are `wake-worker.js` for listening and `chat.js` for speaking.
