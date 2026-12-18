CREATE DATABASE IF NOT EXISTS ecotrack_db;
USE ecotrack_db;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('resident','collector','admin') NOT NULL DEFAULT 'resident',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS bins (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  area VARCHAR(150) NOT NULL,
  location VARCHAR(255),
  status ENUM('Empty','Half full','Full','Overflowing') NOT NULL DEFAULT 'Empty',
  updated_by INT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_bins_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS bin_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  bin_id INT NOT NULL,
  previous_status VARCHAR(30) NOT NULL,
  new_status VARCHAR(30) NOT NULL,
  changed_by INT NULL,
  note VARCHAR(255),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_logs_bin FOREIGN KEY (bin_id) REFERENCES bins(id) ON DELETE CASCADE,
  CONSTRAINT fk_logs_user FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS alerts (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  bin_id INT NULL,
  message VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_alert_bin FOREIGN KEY (bin_id) REFERENCES bins(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS reports (
  id INT AUTO_INCREMENT PRIMARY KEY,
  resident_id INT NOT NULL,
  bin_id INT NULL,
  report_type VARCHAR(100) NOT NULL,
  details TEXT NOT NULL,
  status ENUM('Open','In progress','Resolved') NOT NULL DEFAULT 'Open',
  handled_by INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_reports_resident FOREIGN KEY (resident_id) REFERENCES users(id),
  CONSTRAINT fk_reports_bin FOREIGN KEY (bin_id) REFERENCES bins(id) ON DELETE SET NULL,
  CONSTRAINT fk_reports_handler FOREIGN KEY (handled_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS collection_requests (
  id INT AUTO_INCREMENT PRIMARY KEY,
  bin_id INT NOT NULL,
  resident_id INT NOT NULL,
  collector_id INT NULL,
  notes VARCHAR(500),
  status ENUM('Pending','Completed') NOT NULL DEFAULT 'Pending',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  completed_at TIMESTAMP NULL,
  CONSTRAINT fk_requests_bin FOREIGN KEY (bin_id) REFERENCES bins(id),
  CONSTRAINT fk_requests_resident FOREIGN KEY (resident_id) REFERENCES users(id),
  CONSTRAINT fk_requests_collector FOREIGN KEY (collector_id) REFERENCES users(id) ON DELETE SET NULL
);

-- Demo bin records. Create the first Admin/Collector accounts through registration,
-- then promote their roles with the SQL commands in README.md.
INSERT INTO bins (name,area,location,status)
SELECT 'Colon Street Community Bin','Cebu City','Colon Street, Cebu City','Full'
WHERE NOT EXISTS (SELECT 1 FROM bins WHERE name='Colon Street Community Bin');
INSERT INTO bins (name,area,location,status)
SELECT 'Lahug Barangay Bin','Cebu City','Lahug, Cebu City','Half full'
WHERE NOT EXISTS (SELECT 1 FROM bins WHERE name='Lahug Barangay Bin');
INSERT INTO bins (name,area,location,status)
SELECT 'Downtown Collection Point','Tacloban','Downtown, Tacloban City','Overflowing'
WHERE NOT EXISTS (SELECT 1 FROM bins WHERE name='Downtown Collection Point');
