// Lets `node --test app/tests/` work on Node 22, which reads a folder argument
// as a module path and loads this file.
import './model.test.mjs';
import './pipeline.test.mjs';
import './agent.test.mjs';
import './core.test.mjs';
import './sw.test.mjs';
