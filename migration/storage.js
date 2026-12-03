'use strict';

const { createClient } = require('@supabase/supabase-js');
const path = require('path');
const crypto = require('crypto');

const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'kantinhijau-uploads';

if (!supabaseUrl || !serviceRoleKey) {
  throw new Error('SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib diatur di environment.');
}

// Hanya boleh dipakai di backend. Jangan pernah mengirim service-role key ke browser.
const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function safeExtension(originalName) {
  const ext = path.extname(originalName || '').toLowerCase();
  const allowed = new Set(['.jpg', '.jpeg', '.png', '.webp']);
  if (!allowed.has(ext)) throw new Error('Ekstensi gambar tidak didukung.');
  return ext;
}

async function uploadImage({ buffer, originalName, contentType, folder = 'general' }) {
  if (!Buffer.isBuffer(buffer)) throw new TypeError('File harus berupa Buffer.');
  if (buffer.length > 5 * 1024 * 1024) throw new Error('Ukuran gambar maksimal 5 MB.');
  const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
  if (!allowedTypes.has(contentType)) throw new Error('Gunakan foto JPG, PNG, atau WebP.');

  const ext = safeExtension(originalName);
  const objectPath = `${folder}/${crypto.randomUUID()}${ext}`;
  const { error } = await supabase.storage.from(bucket).upload(objectPath, buffer, {
    contentType,
    upsert: false,
    cacheControl: '3600',
  });
  if (error) throw error;

  const { data } = supabase.storage.from(bucket).getPublicUrl(objectPath);
  return { path: objectPath, url: data.publicUrl };
}

async function removeImage(objectPath) {
  if (!objectPath || typeof objectPath !== 'string') return;
  const { error } = await supabase.storage.from(bucket).remove([objectPath]);
  if (error) throw error;
}

module.exports = { supabase, bucket, uploadImage, removeImage };
