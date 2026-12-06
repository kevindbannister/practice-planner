// Move an approved file into an existing destination folder without ever
// overwriting. Paths are re-validated against local roots on every call.
const fs = require('fs');
const { resolveSource, resolveDestination, PathRejected } = require('./paths');
const { sha256File } = require('./scan');

async function moveApproved(roots, move) {
  let source;
  let dest;
  try {
    dest = await resolveDestination(roots, move.destination_key, move.final_filename, move.stream);
  } catch (e) {
    return e instanceof PathRejected ? e.code : 'move_failed';
  }
  const destExists = await fs.promises.lstat(dest.file).then(() => true, () => false);
  try {
    source = await resolveSource(roots, move.stream, move.source_name);
  } catch (e) {
    // Idempotent replay: already moved earlier but the result never reached Xproflow.
    if (e.code === 'source_missing' && destExists && (await sha256File(dest.file)) === move.content_sha256) return 'moved';
    return e instanceof PathRejected ? e.code : 'move_failed';
  }
  if ((await sha256File(source)) !== move.content_sha256) return 'source_changed';
  if (destExists) return 'name_conflict';
  try {
    try {
      await fs.promises.link(source, dest.file); // atomic; fails with EEXIST rather than overwrite
    } catch (e) {
      if (e.code === 'EEXIST') return 'name_conflict';
      // Different volume or no hard-link support (e.g. cloud File Provider):
      // exclusive copy, verify, then remove the source.
      await fs.promises.copyFile(source, dest.file, fs.constants.COPYFILE_EXCL);
      if ((await sha256File(dest.file)) !== move.content_sha256) {
        await fs.promises.unlink(dest.file);
        return 'move_failed';
      }
    }
    await fs.promises.unlink(source);
    return 'moved';
  } catch (e) {
    return e && e.code === 'EEXIST' ? 'name_conflict' : 'move_failed';
  }
}

module.exports = { moveApproved };
