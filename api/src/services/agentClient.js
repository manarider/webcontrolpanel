import http from 'node:http';

const DEFAULT_SOCKET = '/run/webhost-agent.sock';

/**
 * Sends an HTTP/JSON request to the privileged Go agent over Unix Domain Socket.
 */
export function callAgent(method, path, payload = null, timeoutMs = 30000) {
  const socketPath = process.env.AGENT_SOCKET || DEFAULT_SOCKET;
  const bodyStr = payload ? JSON.stringify(payload) : null;

  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        socketPath,
        path,
        method,
        timeout: timeoutMs,
        headers: bodyStr
          ? {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(bodyStr),
            }
          : {},
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data || '{}');
            if (res.statusCode >= 400 || parsed.ok === false) {
              const err = new Error(parsed.error || `Agent returned HTTP ${res.statusCode}`);
              err.statusCode = res.statusCode;
              return reject(err);
            }
            resolve(parsed);
          } catch (e) {
            reject(new Error(`Invalid JSON from agent: ${e.message}`));
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Agent request timed out'));
    });
    req.on('error', (err) => reject(err));

    if (bodyStr) {
      req.write(bodyStr);
    }
    req.end();
  });
}
