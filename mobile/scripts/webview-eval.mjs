// Runs one JavaScript expression inside the app's page (debug builds only) and prints the result.
const pages = await (await fetch("http://127.0.0.1:9222/json")).json();
const page = pages.find((item) => item.type === "page");
if (!page) throw new Error("The app has no open page.");
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.onopen = resolve;
  socket.onerror = reject;
});
const answer = new Promise((resolve) => {
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id === 1) resolve(message);
  };
});
socket.send(
  JSON.stringify({
    id: 1,
    method: "Runtime.evaluate",
    params: { expression: process.argv[2], awaitPromise: true, returnByValue: true },
  }),
);
const { result } = await answer;
console.log(JSON.stringify(result.exceptionDetails ?? result.result?.value));
socket.close();
