/** A busy page, at will: while `window.kzBusy` is set, React's own turns wait. An init script. */
export function busyAtWill(): void {
  const page = window as unknown as { kzBusy: boolean; kzTurn: () => void };
  const waiting: (() => void)[] = [];
  page.kzBusy = false;
  page.kzTurn = () => {
    page.kzBusy = false;
    for (const run of waiting.splice(0)) run();
  };
  const post = MessagePort.prototype.postMessage;
  // React's scheduler wakes itself with an empty message; every other message passes.
  MessagePort.prototype.postMessage = function (this: MessagePort, ...message: unknown[]) {
    const send = () => Reflect.apply(post, this, message);
    if (page.kzBusy && message.length === 1 && message[0] === null) waiting.push(send);
    else send();
  } as typeof post;
}
