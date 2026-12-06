const { styleText } = require('node:util');

const LEVELS = { debug: 0, info: 1, warn: 2, error: 3 };

const currentLevel = LEVELS[process.env.LOG_LEVEL] ?? LEVELS.info;

const logAt = (level, color, write) => (...args) => {
  if (currentLevel <= LEVELS[level]) write(styleText(color, `[${new Date().toISOString()}] [${level.toUpperCase()}]`), ...args);
};

module.exports = {
  debug: logAt('debug', 'gray', console.log),
  info: logAt('info', 'blue', console.log),
  warn: logAt('warn', 'yellow', console.warn),
  error: logAt('error', 'red', console.error),
};
