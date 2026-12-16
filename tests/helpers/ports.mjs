import net from 'node:net';

// Free ports for a test server, all different: each stays open until all are picked. They are
// below 32768, under the range Linux and macOS hand out for port 0 by default, so a listener that
// another test file opens on port 0 meanwhile cannot take one before the test uses it.
export async function unusedPorts(count) {
  const listeners = [];
  try {
    while (listeners.length < count) {
      const listener = net.createServer();
      const port = 20000 + Math.floor(Math.random() * 10000);
      const free = await new Promise((resolve) => {
        listener.once('error', () => resolve(false));
        listener.listen({ host: '127.0.0.1', port, exclusive: true }, () => resolve(true));
      });
      if (free) listeners.push(listener);
    }
    return listeners.map((listener) => listener.address().port);
  } finally {
    await Promise.all(listeners.map((listener) => new Promise((resolve) => listener.close(resolve))));
  }
}
