'use strict';

const session = require('express-session');
const connectPgSimple = require('connect-pg-simple');
const { pool } = require('./postgres');

const PgSession = connectPgSimple(session);

function createSessionMiddleware() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('SESSION_SECRET wajib diatur dan minimal 32 karakter.');
  }

  return session({
    name: 'kantinhijau.sid',
    secret,
    resave: false,
    saveUninitialized: false,
    store: new PgSession({
      pool,
      tableName: 'user_sessions',
      createTableIfMissing: true,
      pruneSessionInterval: 15 * 60,
    }),
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    },
  });
}

module.exports = { createSessionMiddleware };
