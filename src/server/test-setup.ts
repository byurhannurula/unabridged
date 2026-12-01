import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Each test file runs in its own process. A private data dir stops them from locking one shared
// SQLite file, and keeps tests out of the developer's ./data.
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'unabridged-test-'));
