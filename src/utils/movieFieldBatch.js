// Writes a batch of per-film metadata fields (a backfill's results) in one go:
// one local commit, one multi-path update(). Was Home's writeMovieFieldBatch;
// moved here (2026-12-14) so the Score / Songs lists can run their own
// backfill without Home. See .claude/rules/data-writes.md: batch, leaf paths.
export async function writeMovieFieldBatch (store, batch, fieldsFor) {
  const entries = [];
  const updates = {};

  batch.forEach((item) => {
    // Read fresh from state (not a captured closure) so this reflects
    // whatever else might be true of the entry right now.
    const existingEntry = store.state.movieLog[item.dbKey];
    if (!existingEntry) return;

    const fields = fieldsFor(item);
    entries.push({ key: item.dbKey, value: { ...existingEntry, movie: { ...existingEntry.movie, ...fields } } });
    // Individual leaf-path keys (not the whole `movie` object) so this
    // can never clobber sibling fields like cast/crew/genres with a
    // possibly-stale local snapshot.
    Object.entries(fields).forEach(([field, value]) => {
      updates[`movieLog/${item.dbKey}/movie/${field}`] = value;
    });
  });

  if (entries.length) {
    store.commit('setMovieLogEntries', entries);
  }
  if (Object.keys(updates).length) {
    // No durable-queue treatment needed here (unlike a user-authored
    // rating) - this is re-fetchable metadata, not irreplaceable data,
    // and the whole operation is naturally safe to just re-run if a
    // batch write fails.
    await store.dispatch('updateDatabaseEntriesNow', updates);
  }
}
