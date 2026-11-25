-- A pending invitation is not a membership or a permission granted to any
-- existing session. Only an email-link redemption can accept it.
CREATE TABLE pending_team_invites (
  team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  email_normalized TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('coordinador', 'integrante')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (team_id, email_normalized)
);
CREATE INDEX idx_pending_team_invites_email ON pending_team_invites(email_normalized);

-- This runs inside the existing transaction that consumes the single-use
-- challenge and creates the verified session. A guarded UPDATE that doesn't
-- consume a challenge never fires it.
CREATE TRIGGER accept_team_invites AFTER UPDATE OF consumed_at ON login_challenges
WHEN OLD.consumed_at IS NULL AND NEW.consumed_at IS NOT NULL
BEGIN
  INSERT INTO memberships (user_id, team_id, role, created_at)
  SELECT u.id, i.team_id, i.role, i.created_at
  FROM pending_team_invites i JOIN users u ON u.email_normalized = i.email_normalized
  WHERE u.id = NEW.user_id
  ON CONFLICT(user_id, team_id) DO NOTHING;
  DELETE FROM pending_team_invites
  WHERE email_normalized = (SELECT email_normalized FROM users WHERE id = NEW.user_id);
END;

-- Removing a member ends access to their team data, including the cross-team
-- inbox, and releases their assignments in that team only.
CREATE TRIGGER clear_revoked_membership AFTER DELETE ON memberships
BEGIN
  UPDATE tasks SET assignee_id = NULL WHERE team_id = OLD.team_id AND assignee_id = OLD.user_id;
  DELETE FROM notices WHERE team_id = OLD.team_id AND user_id = OLD.user_id;
END;

-- Close races between task assignment/notification and roster removal. The
-- application checks the member first; these guards enforce it at write time.
CREATE TRIGGER require_task_member_on_insert BEFORE INSERT ON tasks
WHEN NEW.assignee_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM memberships WHERE team_id = NEW.team_id AND user_id = NEW.assignee_id
)
BEGIN
  SELECT RAISE(ABORT, 'task assignee is not a team member');
END;

CREATE TRIGGER require_task_member_on_update BEFORE UPDATE OF assignee_id, team_id ON tasks
WHEN NEW.assignee_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM memberships WHERE team_id = NEW.team_id AND user_id = NEW.assignee_id
)
BEGIN
  SELECT RAISE(ABORT, 'task assignee is not a team member');
END;

CREATE TRIGGER require_notice_member BEFORE INSERT ON notices
WHEN NOT EXISTS (SELECT 1 FROM memberships WHERE team_id = NEW.team_id AND user_id = NEW.user_id)
BEGIN
  SELECT RAISE(ABORT, 'notice recipient is not a team member');
END;
