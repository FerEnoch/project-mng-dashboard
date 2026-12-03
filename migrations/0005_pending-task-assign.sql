-- A reservation is distinct from a membership and carries no board access.
ALTER TABLE tasks ADD COLUMN pending_assignee_email TEXT;
ALTER TABLE tasks ADD COLUMN assignment_claim TEXT;
CREATE INDEX idx_tasks_pending_assignee ON tasks(team_id, pending_assignee_email);

-- Membership insertion happens inside the single-use link redemption batch.
-- Claim only reservations backed by this team's pending invitation.
CREATE TRIGGER claim_pending_tasks AFTER INSERT ON memberships
WHEN EXISTS (
  SELECT 1 FROM pending_team_invites i JOIN users u ON u.email_normalized = i.email_normalized
  WHERE i.team_id = NEW.team_id AND u.id = NEW.user_id
)
BEGIN
  UPDATE tasks SET assignee_id = NEW.user_id, pending_assignee_email = NULL,
    assignment_claim = (SELECT consumed_at FROM login_challenges WHERE user_id = NEW.user_id)
  WHERE team_id = NEW.team_id
    AND pending_assignee_email = (SELECT email_normalized FROM users WHERE id = NEW.user_id);
END;

-- If redemption won the race after application validation, resolve the
-- reservation to the membership rather than leaving an orphaned email.
CREATE TRIGGER resolve_late_pending_insert AFTER INSERT ON tasks
WHEN NEW.pending_assignee_email IS NOT NULL AND EXISTS (
  SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id
  WHERE m.team_id = NEW.team_id AND u.email_normalized = NEW.pending_assignee_email
)
BEGIN
  UPDATE tasks SET assignee_id = (SELECT u.id FROM memberships m JOIN users u ON u.id = m.user_id
    WHERE m.team_id = NEW.team_id AND u.email_normalized = NEW.pending_assignee_email), pending_assignee_email = NULL
  WHERE id = NEW.id;
END;

CREATE TRIGGER resolve_late_pending_update AFTER UPDATE OF pending_assignee_email ON tasks
WHEN NEW.pending_assignee_email IS NOT NULL AND EXISTS (
  SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id
  WHERE m.team_id = NEW.team_id AND u.email_normalized = NEW.pending_assignee_email
)
BEGIN
  UPDATE tasks SET assignee_id = (SELECT u.id FROM memberships m JOIN users u ON u.id = m.user_id
    WHERE m.team_id = NEW.team_id AND u.email_normalized = NEW.pending_assignee_email), pending_assignee_email = NULL
  WHERE id = NEW.id;
END;
