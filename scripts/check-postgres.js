'use strict';
require('dotenv').config();
const { checkConnection, pool } = require('../migration/postgres');

checkConnection()
  .then((info) => {
    console.log('PostgreSQL terhubung:', info.database);
    console.log('Waktu server:', info.server_time);
  })
  .catch((error) => {
    console.error('Koneksi PostgreSQL gagal:', error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
