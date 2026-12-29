import { useEffect, useState } from "react";
import * as api from "../lib/api";
import { refreshFeeds } from "../lib/hooks";
import { useGate, useSession, useToast } from "../lib/session";
import type { Person } from "../lib/types";

export function FollowButton({ person, onChange }: { person: Person; onChange?: (following: boolean) => void }) {
  const { me } = useSession();
  const gate = useGate();
  const notify = useToast();
  const [following, setFollowing] = useState(false);

  useEffect(() => {
    if (me && me.id !== person.id) api.isFollowing(me.id, person.id).then(setFollowing, () => {});
  }, [me?.id, person.id]);

  if (me?.id === person.id) return null;

  const toggle = () =>
    gate(async (user) => {
      const next = !following;
      setFollowing(next);
      onChange?.(next);
      try {
        await api.setFollow(user.id, person.id, next);
        refreshFeeds();
      } catch (error) {
        setFollowing(!next);
        onChange?.(!next);
        notify(api.explain(error, `That didn't work. Try ${next ? "following" : "unfollowing"} again.`));
      }
    });

  return (
    <button type="button" className={`button ${following ? "" : "button-main"}`} onClick={toggle}>
      {following ? "Unfollow" : "Follow"}
    </button>
  );
}
