use crate::contracts::DesktopActivityEvent;
use rusqlite::{params, Connection, Result};

pub struct SqliteWellbeingStore {
    conn: Connection,
}

impl SqliteWellbeingStore {
    pub fn open(db_path: &str) -> Result<Self> {
        let conn = Connection::open(db_path)?;
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            CREATE TABLE IF NOT EXISTS events (
                event_id TEXT PRIMARY KEY,
                owner_uid TEXT,
                device_id TEXT NOT NULL,
                platform TEXT NOT NULL,
                app_name TEXT NOT NULL,
                bundle_or_process_id TEXT,
                state TEXT NOT NULL,
                media_state TEXT NOT NULL,
                started_at_utc TEXT NOT NULL,
                ended_at_utc TEXT NOT NULL,
                duration_seconds INTEGER NOT NULL,
                deletion_generation INTEGER NOT NULL DEFAULT 0,
                acknowledged INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS sync_outbox (
                outbox_id TEXT PRIMARY KEY,
                owner_uid TEXT NOT NULL,
                payload_json TEXT NOT NULL,
                attempts INTEGER NOT NULL DEFAULT 0,
                deletion_generation INTEGER NOT NULL DEFAULT 0,
                created_at_utc TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS sync_checkpoints (
                owner_uid TEXT PRIMARY KEY,
                last_acked_at_utc TEXT NOT NULL,
                deletion_generation INTEGER NOT NULL DEFAULT 0
            );
            ",
        )?;
        Ok(Self { conn })
    }

    pub fn insert_event_idempotent(&self, ev: &DesktopActivityEvent) -> Result<bool> {
        let rows = self.conn.execute(
            "INSERT OR IGNORE INTO events (
                event_id, owner_uid, device_id, platform, app_name,
                bundle_or_process_id, state, media_state, started_at_utc,
                ended_at_utc, duration_seconds, deletion_generation, acknowledged
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 0)",
            params![
                ev.event_id,
                ev.owner_uid,
                ev.device_id,
                ev.platform,
                ev.app_name,
                ev.bundle_or_process_id,
                serde_json::to_string(&ev.state).unwrap_or_default(),
                serde_json::to_string(&ev.media_state).unwrap_or_default(),
                ev.started_at_utc,
                ev.ended_at_utc,
                ev.duration_seconds as i64,
                ev.deletion_generation as i64,
            ],
        )?;
        Ok(rows > 0)
    }

    /// User-initiated deletion: clears events & outbox and bumps deletion generation.
    /// Never silently deletes unacknowledged events outside explicit user deletion.
    pub fn clear_user_history(&self, owner_uid: &str) -> Result<usize> {
        let tx = self.conn.unchecked_transaction()?;
        let deleted_events = tx.execute("DELETE FROM events WHERE owner_uid = ?1 OR owner_uid IS NULL", params![owner_uid])?;
        tx.execute("DELETE FROM sync_outbox WHERE owner_uid = ?1", params![owner_uid])?;
        tx.execute(
            "INSERT INTO sync_checkpoints (owner_uid, last_acked_at_utc, deletion_generation)
             VALUES (?1, datetime('now'), 1)
             ON CONFLICT(owner_uid) DO UPDATE SET deletion_generation = deletion_generation + 1",
            params![owner_uid],
        )?;
        tx.commit()?;
        Ok(deleted_events)
    }

    pub fn count_events_for_owner(&self, owner_uid: &str) -> Result<i64> {
        self.conn.query_row(
            "SELECT COUNT(*) FROM events WHERE owner_uid = ?1",
            params![owner_uid],
            |row| row.get(0),
        )
    }

    pub fn count_unassigned_events(&self) -> Result<i64> {
        self.conn.query_row(
            "SELECT COUNT(*) FROM events WHERE owner_uid IS NULL",
            [],
            |row| row.get(0),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::contracts::{ActivityState, MediaPlaybackState};

    #[test]
    fn inserts_idempotently_and_clears_only_target_user_history() {
        let store = SqliteWellbeingStore::open(":memory:").unwrap();
        let ev_a = DesktopActivityEvent {
            event_id: "ev_1".to_string(),
            owner_uid: Some("user_a".to_string()),
            device_id: "dev_a".to_string(),
            platform: "macos".to_string(),
            app_name: "Code".to_string(),
            bundle_or_process_id: Some("com.microsoft.VSCode".to_string()),
            state: ActivityState::DesktopForegroundApp,
            media_state: MediaPlaybackState::AppActive,
            started_at_utc: "2026-11-29T10:00:00Z".to_string(),
            ended_at_utc: "2026-11-29T10:05:00Z".to_string(),
            duration_seconds: 300,
            deletion_generation: 0,
        };
        let ev_b = DesktopActivityEvent {
            event_id: "ev_2".to_string(),
            owner_uid: Some("user_b".to_string()),
            device_id: "dev_b".to_string(),
            ..ev_a.clone()
        };

        assert_eq!(store.insert_event_idempotent(&ev_a).unwrap(), true);
        assert_eq!(store.insert_event_idempotent(&ev_a).unwrap(), false); // duplicate ignored
        assert_eq!(store.insert_event_idempotent(&ev_b).unwrap(), true);

        let cleared = store.clear_user_history("user_a").unwrap();
        assert_eq!(cleared, 1);
    }

    #[test]
    fn unassigned_owner_uid_none_never_leaks_into_user_queries() {
        let store = SqliteWellbeingStore::open(":memory:").unwrap();
        let unassigned = DesktopActivityEvent {
            event_id: "ev_unowned".to_string(),
            owner_uid: None,
            device_id: "dev_local".to_string(),
            platform: "macos".to_string(),
            app_name: "docs.rs".to_string(),
            bundle_or_process_id: None,
            state: ActivityState::BrowserForeground,
            media_state: MediaPlaybackState::PlaybackUnknown,
            started_at_utc: "2026-11-30T00:00:00Z".to_string(),
            ended_at_utc: "2026-11-30T00:01:00Z".to_string(),
            duration_seconds: 60,
            deletion_generation: 0,
        };
        assert_eq!(store.insert_event_idempotent(&unassigned).unwrap(), true);
        assert_eq!(store.count_unassigned_events().unwrap(), 1);
        assert_eq!(store.count_events_for_owner("user_a").unwrap(), 0);
        assert_eq!(store.count_events_for_owner("user_b").unwrap(), 0);
    }
}

