require('dotenv').config();
const { getConfig } = require('./config');
const { createApp } = require('./app');

let config;
try {
  config = getConfig();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const app = createApp();
app.listen(config.port, () => {
  console.log(
    `TalentHub running at http://localhost:${config.port} (DB: ${config.dbClient})`
  );
});
