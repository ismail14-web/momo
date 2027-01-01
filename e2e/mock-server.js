'use strict';
const http = require('http');
/** Behaves like LM Studio's local server. `mode` changes what it does. */
function mockServer() {
  const state = { mode: 'normal', requests: [] };
  const server = http.createServer((req, res) => {
    const json = (code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (state.mode === 'down') { req.socket.destroy(); return; }
    if (req.url === '/api/v0/models') return json(200, { data: state.mode === 'empty' ? [] : [{ id: 'text-embedding-nomic', type: 'embeddings', state: 'loaded' }, { id: 'qwen/qwen3.5-9b', type: 'llm', state: 'not-loaded' }, { id: 'qwen/qwen3.5-4b', type: 'llm', state: 'not-loaded' }] });
    if (req.url === '/v1/models') return json(200, { data: state.mode === 'empty' ? [] : [{ id: 'qwen/qwen3.5-4b' }] });
    if (req.url !== '/v1/chat/completions') return json(404, { error: 'nope' });
    let body = ''; req.on('data', (d) => { body += d; }); req.on('end', async () => {
      const q = JSON.parse(body); state.requests.push(q);
      if (state.mode === 'strict' && q.reasoning_effort) return json(400, { error: { message: 'does not support reasoning configuration' } });
      if (state.mode === 'oom') return json(500, { error: { message: 'Failed to load model: not enough memory' } });
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const send = (delta, finish_reason = null) => res.write(`data: ${JSON.stringify({ choices: [{ delta, finish_reason }] })}\n\n`);
      const text = q.max_tokens === 1 ? 'H' : state.mode === 'think' ? '<think>hmm, let me see</think>\n\nThe answer is **42**.'
        : 'Great question! The sky looks blue because air scatters **blue light** more than red light.\n\n- Short waves bounce around more\n- So blue reaches your eyes from everywhere\n\n```js\nconst sky = "blue";\n```\nAt sunset the light travels further, so the reds win.';
      if (state.mode === 'think') send({ reasoning_content: 'thinking' });
      for (const part of text.match(/[\s\S]{1,6}/g)) { if (res.destroyed) return; send({ content: part }); await new Promise((r) => setTimeout(r, state.mode === 'slow' ? 120 : 12)); }
      send({}, 'stop'); res.end('data: [DONE]\n\n');
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, state, url: `http://127.0.0.1:${server.address().port}` })));
}
module.exports = { mockServer };
