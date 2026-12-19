const path = require("path");

const polyfillPath = path.resolve(__dirname, "node-polyfills.cjs");
require(polyfillPath);

// Propagate polyfill to child worker processes spawned by Metro/Expo.
const existingNodeOptions = process.env.NODE_OPTIONS || "";
if (!existingNodeOptions.includes("node-polyfills.cjs")) {
  const quotedPath = polyfillPath.includes(" ") ? `"${polyfillPath}"` : polyfillPath;
  process.env.NODE_OPTIONS = `${existingNodeOptions} --require ${quotedPath}`.trim();
}

require("expo/bin/cli");
