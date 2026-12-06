from app.accounts.security import FirebaseIdentity
from test_seller import complete_profile, payment_deal, preview


def test_google_profile_and_linked_sign_in_keep_the_same_account(preview):
    client, _, identity = preview
    email = "buyer@example.com"
    identity["phone"] = FirebaseIdentity("google-account", None, email)
    profile = complete_profile(client)
    assert profile["email"] == email and profile["mobile"] is None
    assert client.get("/api/v1/deals").status_code == 200

    identity["phone"] = FirebaseIdentity("google-account", "+916000000070", email)
    linked = client.get("/api/v1/users/me").json()
    assert linked["id"] == profile["id"] and linked["complete"]
    assert linked["mobile"] == "+916000000070"

    identity["phone"] = FirebaseIdentity("separate-account", None, email)
    other = client.get("/api/v1/users/me").json()
    assert other["id"] != linked["id"]


def test_google_contact_is_only_shared_after_both_commissions(payment_deal):
    client, _, identity, _, seller, buyer, outsider, deal, _ = payment_deal
    base = f"/api/v1/deals/{deal}"
    google_buyer = FirebaseIdentity(buyer.uid, None, "buyer@example.com")
    identity["phone"] = google_buyer
    assert client.get("/api/v1/users/me").json()["email"] == google_buyer.email
    client.post(f"{base}/payments/simulate").raise_for_status()
    identity["phone"] = seller
    assert client.get(f"{base}/contact").status_code == 403
    client.post(f"{base}/payments/simulate").raise_for_status()
    contact = client.get(f"{base}/contact").json()
    assert contact["email"] == google_buyer.email and contact["mobile"] is None
    identity["phone"] = outsider
    assert client.get(f"{base}/contact").status_code == 404
