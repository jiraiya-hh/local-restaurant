//! Updating the program from GitHub, only when the counter asks for it.

use crate::error::{refuse, Error, Result};
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

/// The version of this program. Only the update test builds one with another number.
pub const VERSION: &str = match option_env!("LOCAL_RESTAURANT_VERSION") {
	Some(version) => version,
	None => env!("CARGO_PKG_VERSION"),
};
/// Set for the new program, which then waits until the old one has let go of the port.
pub const JUST_UPDATED: &str = "LOCAL_RESTAURANT_JUST_UPDATED";

const LATEST: &str = "https://api.github.com/repos/jiraiya-hh/local-restaurant/releases/latest";
const SUMS: &str = "SHA256SUMS.txt";
const MOST_BYTES: u64 = 100 * 1024 * 1024;

#[derive(Serialize)]
pub struct Offer {
	version: String,
	newer: bool,
	notes: String,
	#[serde(skip)]
	files: Vec<(String, String)>,
}

/// The name of the download for this kind of computer.
fn file_name() -> Result<&'static str> {
	match (std::env::consts::OS, std::env::consts::ARCH) {
		("windows", "x86_64") => Ok("local-restaurant-windows-x64.exe"),
		("linux", "x86_64") => Ok("local-restaurant-linux-x64"),
		_ => refuse("There is no ready-made version for this kind of computer."),
	}
}

/// Where to ask. Only test builds listen to the environment variable.
fn latest_address() -> String {
	let test = std::env::var("LOCAL_RESTAURANT_UPDATES")
		.ok()
		.filter(|_| cfg!(debug_assertions));
	test.unwrap_or_else(|| LATEST.to_string())
}

fn download(address: &str) -> Result<Vec<u8>> {
	let agent: ureq::Agent = ureq::Agent::config_builder()
		.timeout_connect(Some(Duration::from_secs(10)))
		.timeout_global(Some(Duration::from_secs(280)))
		.user_agent("local-restaurant")
		.build()
		.into();
	let failed = |e: ureq::Error| {
		Error::Refused(format!(
			"The update could not be reached. Is there internet? ({e})"
		))
	};
	let mut answer = agent.get(address).call().map_err(failed)?;
	answer.body_mut()
		.with_config()
		.limit(MOST_BYTES)
		.read_to_vec()
		.map_err(failed)
}

/// Asks GitHub for the newest version.
pub fn look() -> Result<Offer> {
	let strange = || Error::Refused("The update page gave a strange answer.".into());
	let page: Value =
		serde_json::from_slice(&download(&latest_address())?).map_err(|_| strange())?;
	let version = page["tag_name"]
		.as_str()
		.ok_or_else(strange)?
		.trim_start_matches('v');
	let newest = numbers(version).ok_or_else(strange)?;
	let files = page["assets"]
		.as_array()
		.ok_or_else(strange)?
		.iter()
		.filter_map(|a| {
			let text = |key: &str| a[key].as_str().map(String::from);
			Some((text("name")?, text("browser_download_url")?))
		});
	Ok(Offer {
		version: version.to_string(),
		newer: Some(newest) > numbers(VERSION),
		notes: page["body"].as_str().unwrap_or("").to_string(),
		files: files.collect(),
	})
}

/// "1.20.3" as numbers, so that 1.20 is newer than 1.9.
fn numbers(version: &str) -> Option<[u32; 3]> {
	let mut parts = version.split('.').map(|p| p.parse().ok());
	let found = [parts.next()??, parts.next()??, parts.next()??];
	parts.next().is_none().then_some(found)
}

/// Puts the newest version in place of `program`. The old one is kept beside it. Until
/// the last step nothing is touched, so any failure leaves the restaurant working.
pub fn install(program: &Path) -> Result<()> {
	let offer = look()?;
	if !offer.newer {
		return refuse("This is already the newest version.");
	}
	let get = |name: &str| match offer.files.iter().find(|(n, _)| n == name) {
		Some((_, address)) => download(address),
		None => refuse(format!(
			"Version {} is not ready yet: {name} is missing.",
			offer.version
		)),
	};
	let name = file_name()?;
	let sums = get(SUMS)?;
	let bytes = get(name)?;
	if !matches_sum(&bytes, name, &String::from_utf8_lossy(&sums)) {
		return refuse("The download is damaged. Nothing was changed; please try again.");
	}
	let new = beside(program, "new");
	let result = write_program(&new, &bytes)
		.and_then(|()| try_out(&new, &offer.version))
		.and_then(|()| swap(program, &new));
	if result.is_err() && new.exists() {
		if let Err(e) = std::fs::remove_file(&new) {
			eprintln!("{} could not be removed: {e}", new.display());
		}
	}
	result
}

fn matches_sum(bytes: &[u8], name: &str, sums: &str) -> bool {
	let ours: String = Sha256::digest(bytes)
		.iter()
		.map(|b| format!("{b:02x}"))
		.collect();
	sums.lines()
		.filter_map(|line| line.split_once(char::is_whitespace))
		.any(|(sum, file)| file.trim_start_matches([' ', '*']) == name && sum == ours)
}

/// "local-restaurant.exe" becomes "local-restaurant-old.exe": Windows starts only .exe files.
fn beside(program: &Path, word: &str) -> PathBuf {
	let stem = program.file_stem().unwrap_or_default().to_string_lossy();
	let end = program
		.extension()
		.map_or(String::new(), |e| format!(".{}", e.to_string_lossy()));
	program.with_file_name(format!("{stem}-{word}{end}"))
}

fn not_written(e: std::io::Error) -> Error {
	Error::Refused(format!(
		"The new version could not be put in the program's folder: {e}"
	))
}

fn write_program(path: &Path, bytes: &[u8]) -> Result<()> {
	std::fs::write(path, bytes).map_err(not_written)?;
	#[cfg(unix)]
	{
		use std::os::unix::fs::PermissionsExt;
		let runnable = std::fs::Permissions::from_mode(0o755);
		std::fs::set_permissions(path, runnable).map_err(not_written)?;
	}
	Ok(())
}

/// Starts the new program once, to be sure that it runs on this computer.
fn try_out(program: &Path, version: &str) -> Result<()> {
	let answer = Command::new(program).arg("--version").output();
	let works = answer.is_ok_and(|a| {
		String::from_utf8_lossy(&a.stdout).trim() == format!("local-restaurant {version}")
	});
	if !works {
		return refuse(
			"The new version does not run on this computer. Nothing was changed.",
		);
	}
	Ok(())
}

fn swap(program: &Path, new: &Path) -> Result<()> {
	let old = beside(program, "old");
	if old.exists() {
		std::fs::remove_file(&old).map_err(not_written)?;
	}
	std::fs::rename(program, &old).map_err(not_written)?;
	if let Err(e) = std::fs::rename(new, program) {
		std::fs::rename(&old, program).map_err(not_written)?;
		return Err(not_written(e));
	}
	Ok(())
}

/// Starts the new program with the same options and ends this one.
pub fn restart(program: &Path) -> std::io::Result<()> {
	let mut next = Command::new(program);
	next.args(std::env::args_os().skip(1))
		.env(JUST_UPDATED, "1");
	#[cfg(unix)]
	{
		use std::os::unix::process::CommandExt;
		Err(next.exec())
	}
	#[cfg(not(unix))]
	{
		next.spawn().map(|_| ())
	}
}

#[cfg(test)]
mod tests {
	use super::*;

	#[test]
	fn versions_compare_as_numbers() {
		assert!(numbers("0.10.0") > numbers("0.9.9"));
		assert!(numbers("1.0.0") > numbers("0.99.0"));
		for strange in ["", "1.2", "1.2.3.4", "1.2.x", "1.2.3-beta"] {
			assert_eq!(numbers(strange), None, "{strange}");
		}
	}

	#[test]
	fn only_the_right_file_with_the_right_sum_is_accepted() {
		let sum = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
		assert!(matches_sum(b"abc", "x", &format!("{sum}  x\n")));
		assert!(!matches_sum(b"abd", "x", &format!("{sum}  x\n")));
		assert!(!matches_sum(b"abc", "x", &format!("{sum}  other-x\n")));
		assert!(!matches_sum(b"abc", "x", ""));
	}
}
