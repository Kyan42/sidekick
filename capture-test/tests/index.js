// Lets `node --test capture-test/tests/` work on Node 22, which reads a folder
// argument as a module path and loads this file.
import './bursts.test.mjs';
import './groups.test.mjs';
import './two.test.mjs';
import './link.test.mjs';
import './transit.test.mjs';
import './dev.test.mjs';
