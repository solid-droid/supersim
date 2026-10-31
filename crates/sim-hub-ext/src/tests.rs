use super::*;

const NOW: i64 = 1_000_000;

#[test]
fn accounts_log_in_with_signed_tokens_that_servers_can_check() {
    let players = Players::in_memory().unwrap();
    let ana = players.create_account("Ana", "correct horse", NOW).unwrap();
    assert!(players.create_account("Ana", "another one", NOW).is_err()); // name taken
    assert!(players.login("Ana", "wrong password", NOW).is_err());
    players.set_role("gm", &ana, "builder", true, NOW).unwrap();
    let (token, claims) = players.login("Ana", "correct horse", NOW).unwrap();
    assert_eq!(claims.roles, vec!["builder".to_string()]);
    // A region server only has the public key.
    assert_eq!(verify_with(&players.public_key(), &token, NOW + 1).unwrap().account, ana);
    assert!(verify_with(&players.public_key(), &token, NOW + SESSION_MS + 1).is_err()); // expired
    let tampered = token.replacen('e', "f", 1);
    assert!(verify_with(&players.public_key(), &tampered, NOW).is_err());
}

#[test]
fn bans_stop_logins_until_they_end() {
    let players = Players::in_memory().unwrap();
    let tom = players.create_account("Tom", "password123", NOW).unwrap();
    players.ban("gm", &tom, NOW + 100, "griefing", NOW).unwrap();
    assert!(players.login("Tom", "password123", NOW + 50).is_err());
    assert!(players.login("Tom", "password123", NOW + 200).is_ok());
}

#[test]
fn the_ledger_is_append_only_and_reconciles() {
    let players = Players::in_memory().unwrap();
    let ana = players.create_account("Ana", "correct horse", NOW).unwrap();
    players.ledger_append("server", &ana, 50, "stone", "quarry", "q1", NOW).unwrap();
    players.ledger_append("server", &ana, -20, "stone", "built a wall", "w1", NOW).unwrap();
    assert_eq!(players.balance(&ana, "stone").unwrap(), 30);
    // Editing or deleting a line is refused by the database itself.
    assert!(players.db.lock().execute("UPDATE ledger SET amount = 999", []).is_err());
    assert!(players.db.lock().execute("DELETE FROM ledger", []).is_err());
}

#[test]
fn changes_are_audited_and_can_be_reverted() {
    let players = Players::in_memory().unwrap();
    let ana = players.create_account("Ana", "correct horse", NOW).unwrap();
    players.add_item("gm", &ana, "sword", 1, NOW).unwrap();
    players.set_title("gm", &ana, "Smith", true, NOW).unwrap();
    players.ledger_append("gm", &ana, 10, "gold", "gift", "g1", NOW).unwrap();
    let log = players.audit_log(10).unwrap();
    assert_eq!(log[0].action, "ledger.append");
    for entry in &log[..3] {
        players.revert("gm", entry.id, NOW + 1).unwrap();
    }
    assert!(players.inventory(&ana).unwrap().is_empty());
    assert_eq!(players.balance(&ana, "gold").unwrap(), 0); // reverted by an opposite line, not an edit
    assert!(players.revert("gm", log[0].id, NOW + 2).is_err()); // only once
}

#[test]
fn a_player_can_export_and_delete_their_data_and_play_style_is_opt_in() {
    let players = Players::in_memory().unwrap();
    let ana = players.create_account("Ana", "correct horse", NOW).unwrap();
    assert!(!players.record_playstyle(&ana, "explorer", 0.7).unwrap());
    players.set_opt_in(&ana, true).unwrap();
    assert!(players.record_playstyle(&ana, "explorer", 0.7).unwrap());
    players.ledger_append("server", &ana, 5, "gold", "quest", "m1", NOW).unwrap();
    let export = players.export(&ana).unwrap();
    assert_eq!(export["account"][0]["name"], "Ana");
    assert_eq!(export["ledger"][0]["amount"], 5);
    assert_eq!(export["playstyle"][0]["key"], "explorer");

    players.delete("Ana", &ana, NOW).unwrap();
    assert!(players.login("Ana", "correct horse", NOW).is_err());
    assert_eq!(players.export(&ana).unwrap()["account"].as_array().unwrap().len(), 0);
    // The money is still accounted for, under an anonymous id.
    let total: i64 = players.db.lock().query_row("SELECT SUM(amount) FROM ledger", [], |r| r.get(0)).unwrap();
    assert_eq!(total, 5);
}

/// Prints a token and public key for checking the TypeScript verifier by hand (`cargo test -- --ignored --nocapture`).
#[test]
#[ignore]
fn print_a_token_for_cross_checking() {
    let players = Players::in_memory().unwrap();
    players.create_account("Ana", "correct horse", NOW).unwrap();
    let (token, _) = players.login("Ana", "correct horse", NOW).unwrap();
    println!("KEY={}\nTOKEN={token}", players.public_key());
}
