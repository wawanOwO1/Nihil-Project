import assert from 'node:assert/strict';
import {
  appendModelVersion,
  resolveModelVersionToken,
  shouldVersionModelUrl,
} from '../src/engine/modelHotReload.js';

{
  const token = resolveModelVersionToken({
    search: '?modelv=abc123',
    env: { DEV: false, VITE_MODEL_VERSION: 'ignored' },
    now: 777,
  });
  assert.equal(token, 'abc123', 'Query-string token should win');
}

{
  const token = resolveModelVersionToken({
    search: '',
    env: { DEV: true },
    now: 42,
  });
  assert.equal(token, 'dev-42', 'Dev token should be time-based');
}

{
  const versioned = appendModelVersion('/assets/models/level_A.glb', 'v9');
  assert.equal(versioned, '/assets/models/level_A.glb?modelv=v9');
}

{
  assert.equal(shouldVersionModelUrl('/assets/models/level_A.glb'), true);
  assert.equal(shouldVersionModelUrl('/assets/audio/shot.wav'), false);
}

console.log('Model hot-reload helpers passed.');
