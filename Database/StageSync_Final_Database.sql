-- =============================================================================
-- StageSync Final Database Schema (submission package)
-- MariaDB 10.4.32 / InnoDB / utf8mb4_unicode_ci
-- =============================================================================
-- Contains structure and required lookup seed values only.
-- Does NOT contain personal records, credentials, or private backups.
-- For a full private restore, use a HeidiSQL/mysqldump export stored outside
-- this repository.
-- =============================================================================

CREATE DATABASE IF NOT EXISTS stagesync_db
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE stagesync_db;

-- -----------------------------------------------------------------------------
-- Lookup tables
-- -----------------------------------------------------------------------------
CREATE TABLE tbl_admin_roles (
  roleID INT NOT NULL AUTO_INCREMENT,
  roleName VARCHAR(30) NOT NULL,
  PRIMARY KEY (roleID),
  UNIQUE KEY uq_admin_roles_name (roleName)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tbl_performer_statuses (
  statusID INT NOT NULL AUTO_INCREMENT,
  statusName VARCHAR(20) NOT NULL,
  PRIMARY KEY (statusID),
  UNIQUE KEY uq_performer_statuses_name (statusName)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tbl_booking_statuses (
  statusID INT NOT NULL AUTO_INCREMENT,
  statusName VARCHAR(30) NOT NULL,
  PRIMARY KEY (statusID),
  UNIQUE KEY uq_booking_statuses_name (statusName)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tbl_schedule_statuses (
  statusID INT NOT NULL AUTO_INCREMENT,
  statusName VARCHAR(20) NOT NULL,
  PRIMARY KEY (statusID),
  UNIQUE KEY uq_schedule_statuses_name (statusName)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tbl_stage_statuses (
  statusID INT NOT NULL AUTO_INCREMENT,
  statusName VARCHAR(20) NOT NULL,
  PRIMARY KEY (statusID),
  UNIQUE KEY uq_stage_statuses_name (statusName)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tbl_performer_types (
  typeID INT NOT NULL AUTO_INCREMENT,
  typeName VARCHAR(50) NOT NULL,
  createdAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (typeID),
  UNIQUE KEY typeName (typeName)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- Core tables
-- -----------------------------------------------------------------------------
CREATE TABLE tbl_admins (
  adminID INT NOT NULL AUTO_INCREMENT,
  username VARCHAR(50) NOT NULL,
  passwordHash VARCHAR(255) NOT NULL,
  role VARCHAR(30) NOT NULL DEFAULT 'Admin',
  roleID INT NULL,
  createdAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (adminID),
  UNIQUE KEY username (username),
  KEY fk_admins_role (roleID),
  CONSTRAINT fk_admins_role FOREIGN KEY (roleID) REFERENCES tbl_admin_roles (roleID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tbl_admin_sessions (
  sessionID INT NOT NULL AUTO_INCREMENT,
  adminID INT NOT NULL,
  sessionToken VARCHAR(100) NOT NULL,
  expiresAt DATETIME NOT NULL,
  createdAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (sessionID),
  KEY fk_sessions_admin (adminID),
  CONSTRAINT fk_sessions_admin FOREIGN KEY (adminID) REFERENCES tbl_admins (adminID) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tbl_announcements (
  announcementID INT NOT NULL AUTO_INCREMENT,
  postedBy INT NOT NULL,
  title VARCHAR(100) NOT NULL,
  message VARCHAR(150) DEFAULT NULL,
  isPublished TINYINT(1) NOT NULL DEFAULT 0,
  createdAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (announcementID),
  KEY fk_announcements_admin (postedBy),
  CONSTRAINT fk_announcements_admin FOREIGN KEY (postedBy) REFERENCES tbl_admins (adminID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tbl_performers (
  performerID INT NOT NULL AUTO_INCREMENT,
  typeID INT NOT NULL,
  username VARCHAR(50) NOT NULL,
  firstName VARCHAR(50) NOT NULL,
  middleName VARCHAR(50) DEFAULT NULL,
  lastName VARCHAR(50) NOT NULL,
  email VARCHAR(100) NOT NULL,
  contactNumber VARCHAR(20) NOT NULL,
  passwordHash VARCHAR(255) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'Active',
  statusID INT NULL,
  createdAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (performerID),
  UNIQUE KEY username (username),
  UNIQUE KEY email (email),
  KEY fk_performers_type (typeID),
  KEY fk_performers_status (statusID),
  CONSTRAINT fk_performers_type FOREIGN KEY (typeID) REFERENCES tbl_performer_types (typeID),
  CONSTRAINT fk_performers_status FOREIGN KEY (statusID) REFERENCES tbl_performer_statuses (statusID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tbl_stages (
  stageID INT NOT NULL AUTO_INCREMENT,
  stageName VARCHAR(100) NOT NULL,
  description VARCHAR(255) DEFAULT NULL,
  location VARCHAR(150) DEFAULT NULL,
  capacity INT NOT NULL,
  hourlyRate DECIMAL(10,2) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'Open',
  statusID INT NULL,
  updatedAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  createdAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (stageID),
  KEY fk_stages_status (statusID),
  CONSTRAINT fk_stages_status FOREIGN KEY (statusID) REFERENCES tbl_stage_statuses (statusID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tbl_stage_schedules (
  scheduleID INT NOT NULL AUTO_INCREMENT,
  stageID INT NOT NULL,
  createdBy INT NOT NULL,
  scheduleDate DATE NOT NULL,
  startTime TIME NOT NULL,
  endTime TIME NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'Available',
  statusID INT NULL,
  updatedAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  createdAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (scheduleID),
  KEY fk_schedules_stage (stageID),
  KEY fk_schedules_admin (createdBy),
  KEY fk_schedules_status (statusID),
  CONSTRAINT fk_schedules_admin FOREIGN KEY (createdBy) REFERENCES tbl_admins (adminID),
  CONSTRAINT fk_schedules_stage FOREIGN KEY (stageID) REFERENCES tbl_stages (stageID) ON DELETE CASCADE,
  CONSTRAINT fk_schedules_status FOREIGN KEY (statusID) REFERENCES tbl_schedule_statuses (statusID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tbl_booking_requests (
  bookingID INT NOT NULL AUTO_INCREMENT,
  performerID INT NOT NULL,
  scheduleID INT NOT NULL,
  processedBy INT DEFAULT NULL,
  eventTitle VARCHAR(150) NOT NULL,
  attendees INT NOT NULL DEFAULT 0,
  totalAmount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  status VARCHAR(30) NOT NULL DEFAULT 'Pending',
  statusID INT NULL,
  remarks VARCHAR(255) DEFAULT NULL,
  createdAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (bookingID),
  KEY fk_bookings_performer (performerID),
  KEY fk_bookings_schedule (scheduleID),
  KEY fk_bookings_admin (processedBy),
  KEY fk_bookings_status (statusID),
  CONSTRAINT fk_bookings_admin FOREIGN KEY (processedBy) REFERENCES tbl_admins (adminID) ON DELETE SET NULL,
  CONSTRAINT fk_bookings_performer FOREIGN KEY (performerID) REFERENCES tbl_performers (performerID),
  CONSTRAINT fk_bookings_schedule FOREIGN KEY (scheduleID) REFERENCES tbl_stage_schedules (scheduleID),
  CONSTRAINT fk_bookings_status FOREIGN KEY (statusID) REFERENCES tbl_booking_statuses (statusID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tbl_cms_contents (
  cmsID INT NOT NULL AUTO_INCREMENT,
  pageName VARCHAR(30) NOT NULL,
  sectionKey VARCHAR(60) NOT NULL,
  contentType VARCHAR(20) NOT NULL DEFAULT 'Text',
  contentValue TEXT DEFAULT NULL,
  updatedBy INT DEFAULT NULL,
  createdAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (cmsID),
  UNIQUE KEY uq_cms_page_section (pageName, sectionKey),
  KEY fk_cms_admin (updatedBy),
  CONSTRAINT fk_cms_admin FOREIGN KEY (updatedBy) REFERENCES tbl_admins (adminID) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tbl_system_settings (
  settingKey VARCHAR(60) NOT NULL,
  settingValue VARCHAR(255) NOT NULL,
  createdAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (settingKey)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- Required lookup seed values (no personal/admin credential rows)
-- -----------------------------------------------------------------------------
INSERT INTO tbl_admin_roles (roleName) VALUES ('Admin'), ('Super Admin');
INSERT INTO tbl_performer_statuses (statusName) VALUES ('Active'), ('Inactive');
INSERT INTO tbl_booking_statuses (statusName) VALUES ('Pending'), ('Approved'), ('Rejected'), ('Cancelled');
INSERT INTO tbl_schedule_statuses (statusName) VALUES ('Available'), ('Blocked'), ('Booked');
INSERT INTO tbl_stage_statuses (statusName) VALUES ('Open');

-- Notes:
-- * Legacy string columns (role/status) remain for transition dual-write.
-- * New registrations must use phone format ^09[0-9]{9}$; no DB CHECK yet.
-- * contactNumber remains VARCHAR to preserve leading zeros.
-- * Do not invent additional stage statuses beyond verified value Open.
