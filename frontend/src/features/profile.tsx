import { Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Bell, LogOut, User } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { AccountLayout } from "@/components/marketplace/shell";
import { act } from "@/components/marketplace/shared";
import { authService, preferencesService, useMarketplace } from "@/services/store";
import { units } from "@/services/rules";
import { LocationFields } from "@/components/marketplace/location-fields";
import { locationLabel, locationParts } from "@/services/locations";
import { toast } from "sonner";
import {
  accountQuery,
  type AccountProfile,
  apiError,
  updateProfile,
  useAccount,
  usePhoneUser,
} from "@/services/accounts";
import { LinkSignIn } from "./link-sign-in";
import { isDemoMode } from "@/services/mode";
import type { Profile } from "@/services/types";

export function ProfilePage({
  complete = false,
  redirect = "/my-listings",
}: {
  complete?: boolean;
  redirect?: string;
}) {
  const s = useMarketplace();
  const live = useAccount();
  const profile = isDemoMode ? s.session?.profile : live.data;
  if (!profile) return <p role="status">Loading your profile…</p>;
  return (
    <ProfileForm
      key={s.session?.id ?? live.data?.id}
      complete={complete}
      initial={profile}
      redirect={redirect}
    />
  );
}
function ProfileForm({
  complete,
  initial,
  redirect,
}: {
  complete: boolean;
  initial: Profile | AccountProfile;
  redirect: string;
}) {
  const [profile, setProfile] = useState(initial);
  const [saving, setSaving] = useState(false);
  const user = usePhoneUser();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  async function save() {
    if (!profile.state || !profile.district.trim()) {
      toast.error("Select a state and enter a district.");
      return;
    }
    const updated = { ...profile, district: profile.district.trim() };
    if (isDemoMode) {
      act(
        () => authService.profile({ ...updated, mobile: updated.mobile ?? "" }),
        "Profile saved in demonstration mode",
      );
      return;
    }
    if (!user) return;
    setSaving(true);
    try {
      const { name, state, district, locality, unit } = updated;
      const saved = await updateProfile(user, { name, state, district, locality, unit });
      queryClient.setQueryData(accountQuery(user).queryKey, saved);
      preferencesService.setUnit(unit);
      toast.success("Profile saved");
      if (complete) await navigate({ href: redirect, replace: true });
    } catch (error) {
      toast.error(apiError(error, "Your profile could not be saved."));
    } finally {
      setSaving(false);
    }
  }
  const email = "email" in initial ? initial.email : null;
  return (
    <AccountLayout>
      <div className="page-heading">
        <div>
          <h1>{complete ? "Complete your profile." : "My profile."}</h1>
          <p className="subtitle">
            Your verified contact is shared with the other participant when a deal unlocks contact
            details.
          </p>
        </div>
        <span className="badge gold">
          {isDemoMode
            ? "Demo account · not SMS verified"
            : initial.mobile
              ? "Mobile verified"
              : "Google verified"}
        </span>
      </div>
      <form
        className="panel max-w-2xl"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="form-field">
          <label htmlFor="profile-name">Full name</label>
          <input
            id="profile-name"
            required
            minLength={2}
            value={profile.name}
            onChange={(e) => setProfile({ ...profile, name: e.target.value })}
          />
        </div>
        <div className="form-field">
          <label htmlFor="profile-mobile">
            {isDemoMode ? "Demonstration mobile number" : "Verified mobile number"}
          </label>
          <input
            id="profile-mobile"
            value={initial.mobile ?? ""}
            placeholder="Add a mobile number from Sign-in methods"
            readOnly
          />
          {isDemoMode && (
            <p className="text-xs text-muted-foreground mt-2">
              No real phone verification has occurred.
            </p>
          )}
        </div>
        {email && (
          <div className="form-field">
            <label htmlFor="profile-email">Verified Google email</label>
            <input id="profile-email" value={email} readOnly />
          </div>
        )}
        <div className="field-grid">
          <LocationFields
            id="profile"
            state={profile.state}
            district={profile.district}
            onChange={(state, district) => setProfile({ ...profile, state, district })}
          />
        </div>
        <div className="form-field">
          <label htmlFor="profile-locality">Locality</label>
          <input
            id="profile-locality"
            value={profile.locality}
            onChange={(e) => setProfile({ ...profile, locality: e.target.value })}
          />
        </div>
        <div className="form-field">
          <label htmlFor="profile-unit">Preferred unit</label>
          <select
            id="profile-unit"
            value={profile.unit}
            onChange={(e) => {
              const u = units.find((u) => u === e.target.value);
              if (u) setProfile({ ...profile, unit: u });
            }}
          >
            {units.map((u) => (
              <option key={u}>{u}</option>
            ))}
          </select>
        </div>
        <Button type="submit" disabled={saving}>
          Save Profile
        </Button>
      </form>
      {!isDemoMode && !complete && user && (
        <LinkSignIn user={user} mobile={initial.mobile} email={email} />
      )}
    </AccountLayout>
  );
}
export function SettingsPage() {
  const s = useMarketplace();
  const navigate = useNavigate();
  const notifications = s.session ? (s.notificationPreferences?.[s.session.id] ?? true) : true;
  return (
    <AccountLayout>
      <div className="page-heading">
        <div>
          <h1>Settings.</h1>
          <p className="subtitle">Make Propown feel right for you.</p>
        </div>
      </div>
      <div className="panel max-w-2xl">
        <h3>Search preferences</h3>
        <div className="field-grid">
          <LocationFields
            id="settings"
            {...locationParts(s.location)}
            optional
            onChange={(state, district) =>
              preferencesService.setLocation(locationLabel(state, district))
            }
          />
          <div className="form-field">
            <label htmlFor="settings-unit">Preferred measurement unit</label>
            <select
              id="settings-unit"
              value={s.unit}
              onChange={(e) => {
                const u = units.find((u) => u === e.target.value);
                if (u) preferencesService.setUnit(u);
              }}
            >
              {units.map((u) => (
                <option key={u}>{u}</option>
              ))}
            </select>
          </div>
        </div>
        <h3 className="mt-6">Notifications</h3>
        <label className="filter-check">
          <input
            type="checkbox"
            checked={notifications}
            onChange={(e) => preferencesService.setNotifications(e.target.checked)}
          />
          Show account notifications
        </label>
        <Button
          variant="outline"
          size="sm"
          onClick={async () => {
            if (!("Notification" in window)) {
              toast.error("Browser notifications are not supported.");
              return;
            }
            const result = await Notification.requestPermission();
            toast.info(
              `Browser notification permission: ${result}. Push delivery is not connected.`,
            );
          }}
        >
          <Bell />
          Browser Notification Permission
        </Button>
        <div className="notice mt-6">
          <User />
          <span>
            Use fictional profile information in this demonstration. Your public seller name and
            contact details are never shown in listings.
          </span>
        </div>
        <div className="actions mt-6">
          <Button variant="outline" asChild>
            <Link to="/privacy">Privacy information</Link>
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              authService.logout();
              void navigate({ to: "/login", replace: true });
            }}
          >
            <LogOut />
            Logout
          </Button>
        </div>
      </div>
    </AccountLayout>
  );
}
