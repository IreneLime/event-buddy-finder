-- Direct messages can be requested by any signed-in member. The recipient
-- must accept before either person can exchange messages.
BEGIN;

ALTER TABLE conversations
  ADD COLUMN direct_status TEXT NOT NULL DEFAULT 'accepted',
  ADD COLUMN direct_requested_by_user_id TEXT,
  ADD COLUMN direct_decided_by_user_id TEXT;

-- Existing DMs were already open, so preserve them as accepted conversations.
UPDATE conversations
SET direct_requested_by_user_id = participant_one_user_id
WHERE kind = 'direct';

ALTER TABLE conversations
  ADD CONSTRAINT conversations_direct_status_check CHECK (
    (kind = 'event' AND direct_status = 'accepted'
      AND direct_requested_by_user_id IS NULL AND direct_decided_by_user_id IS NULL)
    OR
    (kind = 'direct' AND direct_status IN ('pending', 'accepted', 'declined')
      AND direct_requested_by_user_id IN (participant_one_user_id, participant_two_user_id)
      AND (direct_decided_by_user_id IS NULL OR direct_decided_by_user_id IN (participant_one_user_id, participant_two_user_id))
      AND ((direct_status = 'pending' AND direct_decided_by_user_id IS NULL)
        OR (direct_status IN ('accepted', 'declined') AND
          (direct_decided_by_user_id IS NULL OR direct_decided_by_user_id <> direct_requested_by_user_id)))
  )),
  ADD CONSTRAINT conversations_direct_requester_fkey FOREIGN KEY (direct_requested_by_user_id)
    REFERENCES app_users(firebase_uid) ON DELETE RESTRICT,
  ADD CONSTRAINT conversations_direct_decider_fkey FOREIGN KEY (direct_decided_by_user_id)
    REFERENCES app_users(firebase_uid) ON DELETE RESTRICT;

CREATE INDEX conversations_direct_pending_recipient_idx
  ON conversations(direct_status, direct_requested_by_user_id) WHERE kind = 'direct' AND direct_status = 'pending';

COMMIT;
