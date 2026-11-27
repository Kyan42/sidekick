// Lets `node --test app/tests/` work on Node 22, which reads a folder argument
// as a module path and loads this file.
import './model.test.mjs';
import './pipeline.test.mjs';
import './agent.test.mjs';
import './core.test.mjs';
import './sw.test.mjs';
import './nudge.test.mjs';
import './nudge-core.test.mjs';
import './research.test.mjs';
import './research-core.test.mjs';
import './tasks.test.mjs';
import './focus.test.mjs';
import './open-questions.test.mjs';
import './mark.test.mjs';
