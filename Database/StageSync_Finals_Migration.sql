-- =============================================================================
-- StageSync Finals Migration (PROPOSED FOR stagesync_db)
-- MariaDB 10.4.32 / HeidiSQL
-- =============================================================================
-- DO NOT run against stagesync_db until separately approved.
-- This script was verified against the authorized isolated database
-- stagesync_finals_test only.
--
-- Before any live run:
--   1. Export a full private backup of stagesync_db (structure + data).
--   2. Confirm recovery by restoring that backup into an isolated database.
--   3. Obtain explicit approval to modify stagesync_db.
--
-- HeidiSQL: open this file, select the intended database in the dropdown,
-- execute sections one at a time (DDL implicitly commits in MariaDB).
-- Replace the USE line only when intentionally targeting a database.
-- =============================================================================

-- TARGET GUARD: change only after approval. For isolated testing use:
--   USE stagesync_finals_test;
USE stagesync_db;

SELECT DATABASE() AS active_database;
-- STOP if active_database is not the intended target.

-- -----------------------------------------------------------------------------
-- SECTION A — Preflight checks (read-only). Continue only when unexpected_* = 0.
-- -----------------------------------------------------------------------------
SELECT role, COUNT(*) AS record_count FROM tbl_admins GROUP BY role;
SELECT COUNT(*) AS unexpected_roles FROM tbl_admins
 WHERE role IS NULL OR TRIM(role) NOT IN ('Admin', 'Super Admin');

SELECT status, COUNT(*) AS record_count FROM tbl_performers GROUP BY status;
SELECT COUNT(*) AS unexpected_performer_statuses FROM tbl_performers
 WHERE status IS NULL OR TRIM(status) NOT IN ('Active', 'Inactive');

SELECT status, COUNT(*) AS record_count FROM tbl_booking_requests GROUP BY status;
SELECT COUNT(*) AS unexpected_booking_statuses FROM tbl_booking_requests
 WHERE status IS NULL OR TRIM(status) NOT IN ('Pending', 'Approved', 'Rejected', 'Cancelled');

SELECT status, COUNT(*) AS record_count FROM tbl_stage_schedules GROUP BY status;
SELECT COUNT(*) AS unexpected_schedule_statuses FROM tbl_stage_schedules
 WHERE status IS NULL OR TRIM(status) NOT IN ('Available', 'Blocked', 'Booked');

SELECT status, COUNT(*) AS record_count FROM tbl_stages GROUP BY status;
SELECT COUNT(*) AS unexpected_stage_statuses FROM tbl_stages
 WHERE status IS NULL OR TRIM(status) NOT IN ('Open');

-- Informational only: existing phones may fail the new registration policy.
-- Do NOT add a database-wide phone CHECK in this migration.
SELECT COUNT(*) AS performers_total FROM tbl_performers;
SELECT COUNT(*) AS performers_not_matching_new_phone_policy FROM tbl_performers
 WHERE contactNumber NOT REGEXP '^09[0-9]{9}$';

-- -----------------------------------------------------------------------------
-- SECTION B — Lookup tables (roles + justified statuses only)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tbl_admin_roles (
  roleID INT NOT NULL AUTO_INCREMENT,
  roleName VARCHAR(30) NOT NULL,
  PRIMARY KEY (roleID),
  UNIQUE KEY uq_admin_roles_name (roleName)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO tbl_admin_roles (roleName)
SELECT v.roleName FROM (
  SELECT 'Admin' AS roleName UNION ALL
  SELECT 'Super Admin'
) AS v
WHERE NOT EXISTS (
  SELECT 1 FROM tbl_admin_roles r WHERE r.roleName = v.roleName
);

CREATE TABLE IF NOT EXISTS tbl_performer_statuses (
  statusID INT NOT NULL AUTO_INCREMENT,
  statusName VARCHAR(20) NOT NULL,
  PRIMARY KEY (statusID),
  UNIQUE KEY uq_performer_statuses_name (statusName)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO tbl_performer_statuses (statusName)
SELECT v.statusName FROM (
  SELECT 'Active' AS statusName UNION ALL
  SELECT 'Inactive'
) AS v
WHERE NOT EXISTS (
  SELECT 1 FROM tbl_performer_statuses s WHERE s.statusName = v.statusName
);

CREATE TABLE IF NOT EXISTS tbl_booking_statuses (
  statusID INT NOT NULL AUTO_INCREMENT,
  statusName VARCHAR(30) NOT NULL,
  PRIMARY KEY (statusID),
  UNIQUE KEY uq_booking_statuses_name (statusName)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO tbl_booking_statuses (statusName)
SELECT v.statusName FROM (
  SELECT 'Pending' AS statusName UNION ALL
  SELECT 'Approved' UNION ALL
  SELECT 'Rejected' UNION ALL
  SELECT 'Cancelled'
) AS v
WHERE NOT EXISTS (
  SELECT 1 FROM tbl_booking_statuses s WHERE s.statusName = v.statusName
);

CREATE TABLE IF NOT EXISTS tbl_schedule_statuses (
  statusID INT NOT NULL AUTO_INCREMENT,
  statusName VARCHAR(20) NOT NULL,
  PRIMARY KEY (statusID),
  UNIQUE KEY uq_schedule_statuses_name (statusName)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO tbl_schedule_statuses (statusName)
SELECT v.statusName FROM (
  SELECT 'Available' AS statusName UNION ALL
  SELECT 'Blocked' UNION ALL
  SELECT 'Booked'
) AS v
WHERE NOT EXISTS (
  SELECT 1 FROM tbl_schedule_statuses s WHERE s.statusName = v.statusName
);

CREATE TABLE IF NOT EXISTS tbl_stage_statuses (
  statusID INT NOT NULL AUTO_INCREMENT,
  statusName VARCHAR(20) NOT NULL,
  PRIMARY KEY (statusID),
  UNIQUE KEY uq_stage_statuses_name (statusName)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Only verified supported stage status value: Open
INSERT INTO tbl_stage_statuses (statusName)
SELECT v.statusName FROM (
  SELECT 'Open' AS statusName
) AS v
WHERE NOT EXISTS (
  SELECT 1 FROM tbl_stage_statuses s WHERE s.statusName = v.statusName
);

-- -----------------------------------------------------------------------------
-- SECTION C — Add nullable FK columns (retain legacy string columns)
-- -----------------------------------------------------------------------------
-- roleID
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_admins' AND COLUMN_NAME = 'roleID'
);
SET @sql := IF(@col_exists = 0,
  'ALTER TABLE tbl_admins ADD COLUMN roleID INT NULL AFTER role',
  'SELECT ''tbl_admins.roleID already exists'' AS info');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

UPDATE tbl_admins a
JOIN tbl_admin_roles r ON a.role = r.roleName
SET a.roleID = r.roleID
WHERE a.roleID IS NULL OR a.roleID <> r.roleID;

SELECT COUNT(*) AS unmapped_admin_roles FROM tbl_admins WHERE roleID IS NULL;
-- STOP if unmapped_admin_roles <> 0

SET @fk_exists := (
  SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_admins'
    AND CONSTRAINT_NAME = 'fk_admins_role' AND CONSTRAINT_TYPE = 'FOREIGN KEY'
);
SET @sql := IF(@fk_exists = 0,
  'ALTER TABLE tbl_admins ADD CONSTRAINT fk_admins_role FOREIGN KEY (roleID) REFERENCES tbl_admin_roles(roleID)',
  'SELECT ''fk_admins_role already exists'' AS info');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- performer statusID
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_performers' AND COLUMN_NAME = 'statusID'
);
SET @sql := IF(@col_exists = 0,
  'ALTER TABLE tbl_performers ADD COLUMN statusID INT NULL AFTER status',
  'SELECT ''tbl_performers.statusID already exists'' AS info');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

UPDATE tbl_performers p
JOIN tbl_performer_statuses s ON p.status = s.statusName
SET p.statusID = s.statusID
WHERE p.statusID IS NULL OR p.statusID <> s.statusID;

SELECT COUNT(*) AS unmapped_performer_statuses FROM tbl_performers WHERE statusID IS NULL;

SET @fk_exists := (
  SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_performers'
    AND CONSTRAINT_NAME = 'fk_performers_status' AND CONSTRAINT_TYPE = 'FOREIGN KEY'
);
SET @sql := IF(@fk_exists = 0,
  'ALTER TABLE tbl_performers ADD CONSTRAINT fk_performers_status FOREIGN KEY (statusID) REFERENCES tbl_performer_statuses(statusID)',
  'SELECT ''fk_performers_status already exists'' AS info');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- booking statusID
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_booking_requests' AND COLUMN_NAME = 'statusID'
);
SET @sql := IF(@col_exists = 0,
  'ALTER TABLE tbl_booking_requests ADD COLUMN statusID INT NULL AFTER status',
  'SELECT ''tbl_booking_requests.statusID already exists'' AS info');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

UPDATE tbl_booking_requests b
JOIN tbl_booking_statuses s ON b.status = s.statusName
SET b.statusID = s.statusID
WHERE b.statusID IS NULL OR b.statusID <> s.statusID;

SELECT COUNT(*) AS unmapped_booking_statuses FROM tbl_booking_requests WHERE statusID IS NULL;

SET @fk_exists := (
  SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_booking_requests'
    AND CONSTRAINT_NAME = 'fk_bookings_status' AND CONSTRAINT_TYPE = 'FOREIGN KEY'
);
SET @sql := IF(@fk_exists = 0,
  'ALTER TABLE tbl_booking_requests ADD CONSTRAINT fk_bookings_status FOREIGN KEY (statusID) REFERENCES tbl_booking_statuses(statusID)',
  'SELECT ''fk_bookings_status already exists'' AS info');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- schedule statusID
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_stage_schedules' AND COLUMN_NAME = 'statusID'
);
SET @sql := IF(@col_exists = 0,
  'ALTER TABLE tbl_stage_schedules ADD COLUMN statusID INT NULL AFTER status',
  'SELECT ''tbl_stage_schedules.statusID already exists'' AS info');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

UPDATE tbl_stage_schedules g
JOIN tbl_schedule_statuses s ON g.status = s.statusName
SET g.statusID = s.statusID
WHERE g.statusID IS NULL OR g.statusID <> s.statusID;

SELECT COUNT(*) AS unmapped_schedule_statuses FROM tbl_stage_schedules WHERE statusID IS NULL;

SET @fk_exists := (
  SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_stage_schedules'
    AND CONSTRAINT_NAME = 'fk_schedules_status' AND CONSTRAINT_TYPE = 'FOREIGN KEY'
);
SET @sql := IF(@fk_exists = 0,
  'ALTER TABLE tbl_stage_schedules ADD CONSTRAINT fk_schedules_status FOREIGN KEY (statusID) REFERENCES tbl_schedule_statuses(statusID)',
  'SELECT ''fk_schedules_status already exists'' AS info');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- stage statusID
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_stages' AND COLUMN_NAME = 'statusID'
);
SET @sql := IF(@col_exists = 0,
  'ALTER TABLE tbl_stages ADD COLUMN statusID INT NULL AFTER status',
  'SELECT ''tbl_stages.statusID already exists'' AS info');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

UPDATE tbl_stages st
JOIN tbl_stage_statuses s ON st.status = s.statusName
SET st.statusID = s.statusID
WHERE st.statusID IS NULL OR st.statusID <> s.statusID;

SELECT COUNT(*) AS unmapped_stage_statuses FROM tbl_stages WHERE statusID IS NULL;

SET @fk_exists := (
  SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_stages'
    AND CONSTRAINT_NAME = 'fk_stages_status' AND CONSTRAINT_TYPE = 'FOREIGN KEY'
);
SET @sql := IF(@fk_exists = 0,
  'ALTER TABLE tbl_stages ADD CONSTRAINT fk_stages_status FOREIGN KEY (statusID) REFERENCES tbl_stage_statuses(statusID)',
  'SELECT ''fk_stages_status already exists'' AS info');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- Keep legacy string columns. Do not DROP role/status columns in this migration.
-- Do not enforce phone CHECK constraints (existing values are preserved as-is).

-- -----------------------------------------------------------------------------
-- SECTION D — Timestamp defaults for FUTURE inserts only
-- Historical NULL createdAt/updatedAt values are preserved (ALTER DEFAULT
-- does not backfill existing rows).
-- -----------------------------------------------------------------------------
ALTER TABLE tbl_admins
  MODIFY createdAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
  MODIFY updatedAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;

ALTER TABLE tbl_admin_sessions
  MODIFY createdAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
  MODIFY updatedAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;

ALTER TABLE tbl_announcements
  MODIFY createdAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
  MODIFY updatedAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;

ALTER TABLE tbl_booking_requests
  MODIFY createdAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
  MODIFY updatedAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;

ALTER TABLE tbl_performers
  MODIFY createdAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
  MODIFY updatedAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;

ALTER TABLE tbl_performer_types
  MODIFY createdAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
  MODIFY updatedAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;

ALTER TABLE tbl_stages
  MODIFY createdAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
  MODIFY updatedAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;

ALTER TABLE tbl_stage_schedules
  MODIFY createdAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
  MODIFY updatedAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;

ALTER TABLE tbl_system_settings
  MODIFY createdAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
  MODIFY updatedAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;

-- tbl_cms_contents.updatedAt already uses DEFAULT current_timestamp ON UPDATE.
ALTER TABLE tbl_cms_contents
  MODIFY createdAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP;

-- Align booking string default with verified Title-case status values.
ALTER TABLE tbl_booking_requests
  MODIFY status VARCHAR(30) NOT NULL DEFAULT 'Pending';

ALTER TABLE tbl_stages
  MODIFY status VARCHAR(20) NOT NULL DEFAULT 'Open';

ALTER TABLE tbl_stage_schedules
  MODIFY status VARCHAR(20) NOT NULL DEFAULT 'Available';

-- -----------------------------------------------------------------------------
-- SECTION E — Postflight verification (all mismatch/unmapped counts must be 0)
-- -----------------------------------------------------------------------------
SELECT DATABASE() AS active_database;

SELECT COUNT(*) AS unmapped_admin_roles FROM tbl_admins WHERE roleID IS NULL;
SELECT COUNT(*) AS mismatched_admin_roles FROM tbl_admins a
 LEFT JOIN tbl_admin_roles r ON r.roleID = a.roleID
 WHERE r.roleID IS NULL OR a.role <> r.roleName;

SELECT COUNT(*) AS unmapped_performer_statuses FROM tbl_performers WHERE statusID IS NULL;
SELECT COUNT(*) AS mismatched_performer_statuses FROM tbl_performers p
 LEFT JOIN tbl_performer_statuses s ON s.statusID = p.statusID
 WHERE s.statusID IS NULL OR p.status <> s.statusName;

SELECT COUNT(*) AS unmapped_booking_statuses FROM tbl_booking_requests WHERE statusID IS NULL;
SELECT COUNT(*) AS mismatched_booking_statuses FROM tbl_booking_requests b
 LEFT JOIN tbl_booking_statuses s ON s.statusID = b.statusID
 WHERE s.statusID IS NULL OR b.status <> s.statusName;

SELECT COUNT(*) AS unmapped_schedule_statuses FROM tbl_stage_schedules WHERE statusID IS NULL;
SELECT COUNT(*) AS mismatched_schedule_statuses FROM tbl_stage_schedules g
 LEFT JOIN tbl_schedule_statuses s ON s.statusID = g.statusID
 WHERE s.statusID IS NULL OR g.status <> s.statusName;

SELECT COUNT(*) AS unmapped_stage_statuses FROM tbl_stages WHERE statusID IS NULL;
SELECT COUNT(*) AS mismatched_stage_statuses FROM tbl_stages st
 LEFT JOIN tbl_stage_statuses s ON s.statusID = st.statusID
 WHERE s.statusID IS NULL OR st.status <> s.statusName;

SELECT COUNT(*) AS historical_null_createdAt_performers FROM tbl_performers WHERE createdAt IS NULL;
SELECT COUNT(*) AS performers_not_matching_new_phone_policy FROM tbl_performers
 WHERE contactNumber NOT REGEXP '^09[0-9]{9}$';

SHOW TABLES;
