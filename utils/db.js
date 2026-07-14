// utils/db.js
// Shared PostgreSQL connection pool for the EcoPulse app.
// Loaded only on the server (API routes / server components).

require("dotenv").config();
const { Pool } = require("pg");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

module.exports = { pool };

// Convenience query helper.
module.exports.query = (text, params) => pool.query(text, params);
