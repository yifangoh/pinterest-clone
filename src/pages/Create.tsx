import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router";
import * as api from "../lib/api";
import { refreshFeeds, useTitle } from "../lib/hooks";
import { ACCEPT, MediaError, prepareMedia, removeFiles, upload, type PreparedMedia } from "../lib/media";
import { useSession, useToast } from "../lib/session";
import { PinFields, readPinFields, type PinFieldValues } from "../components/PinFields";
import { Field, Icon } from "../components/ui";
import type { Board, Pin } from "../lib/types";

export function Create() {
  const { me, boards, lastBoard, save } = useSession();
  const notify = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  useTitle("Create a pin");

  // Filled in when a page is shared to the installed app.
  const shared = params.get("url") ?? params.get("text")?.match(/https?:\/\/\S+/)?.[0] ?? "";
  const [values, setValues] = useState<PinFieldValues>({
    title: (params.get("title") ?? "").slice(0, 100),
    description: "",
    alt_text: "",
    link_url: shared,
    topic_slug: "",
  });
  const [errors, setErrors] = useState<Partial<Record<keyof PinFieldValues, string>>>({});
  const [boardId, setBoardId] = useState<string | null>(null);
  const [media, setMedia] = useState<PreparedMedia | null>(null);
  const [mediaError, setMediaError] = useState("");
  const [step, setStep] = useState<"idle" | "reading" | "posting">("idle");
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => () => void (media && URL.revokeObjectURL(media.previewUrl)), [media]);

  async function choose(file: File | undefined) {
    if (!file) return;
    setMediaError("");
    setStep("reading");
    try {
      setMedia(await prepareMedia(file));
    } catch (error) {
      setMediaError(error instanceof MediaError ? error.message : "That file couldn't be opened. Try another.");
    }
    setStep("idle");
  }

  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      const file = [...(event.clipboardData?.files ?? [])].find((f) => /^(image|video)\//.test(f.type));
      if (file) choose(file);
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, []);

  function drop(event: DragEvent) {
    event.preventDefault();
    setOver(false);
    choose(event.dataTransfer.files[0]);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const { fields, errors } = readPinFields(values);
    setErrors(errors);
    if (!media) setMediaError("Choose a picture or video first.");
    if (!fields || !media || !me) return;

    setStep("posting");
    const id = crypto.randomUUID();
    const uploaded: string[] = [];
    try {
      const mediaPath = await upload("pins", me.id, id, media.file);
      uploaded.push(mediaPath);
      const posterPath = media.poster ? await upload("pins", me.id, `${id}-poster`, media.poster) : null;
      if (posterPath) uploaded.push(posterPath);
      await api.createPin({
        ...fields,
        id,
        author_id: me.id,
        media_type: media.type,
        media_path: mediaPath,
        poster_path: posterPath,
        width: media.width,
        height: media.height,
        duration_seconds: media.duration,
        color: media.color,
      });
    } catch (error) {
      // Don't leave files behind for a pin that never got posted.
      if (uploaded.length) removeFiles("pins", uploaded).catch(() => {});
      notify(api.explain(error, "The pin didn't post. Try again."));
      setStep("idle");
      return;
    }
    refreshFeeds();
    const chosen: Board | undefined = boards.find((board) => board.id === (boardId ?? lastBoard?.id));
    if (chosen && boardId !== "") await save({ id } as Pin, chosen);
    notify("Pin posted");
    navigate(`/pin/${id}`, { replace: true });
  }

  return (
    <form className="create" onSubmit={submit}>
      <h1 className="page-title">Create a pin</h1>
      <div className="create-columns">
        <div>
          <div
            className={`drop ${over ? "drop-over" : ""} ${media ? "drop-full" : ""} ${mediaError ? "drop-bad" : ""}`}
            onDragOver={(event) => {
              event.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={drop}
          >
            {media ? (
              media.type === "video" ? (
                <video src={media.previewUrl} controls muted loop playsInline aria-label="Your video" />
              ) : (
                <img src={media.previewUrl} alt="Your picture" />
              )
            ) : (
              <button type="button" className="drop-button" onClick={() => picker.current!.click()}>
                <Icon name="image" size={40} />
                <strong>{step === "reading" ? "Opening the file" : "Choose a picture or video"}</strong>
                <span>Or drop one here, or paste it. Videos can be up to 50 MB.</span>
              </button>
            )}
            <input ref={picker} type="file" accept={ACCEPT} hidden onChange={(e) => {
              choose(e.target.files?.[0]);
              e.target.value = "";
            }} />
          </div>
          {mediaError && <p className="field-error" role="alert">{mediaError}</p>}
          {media && step !== "posting" && (
            <button type="button" className="text-button" onClick={() => picker.current!.click()}>
              Choose a different file
            </button>
          )}
        </div>
        <div className="form">
          <PinFields values={values} errors={errors} onChange={setValues} />
          {boards.length > 0 && (
            <Field label="Save to one of your boards">
              <select value={boardId ?? lastBoard?.id ?? ""} onChange={(e) => setBoardId(e.target.value)}>
                <option value="">Don't save it to a board</option>
                {boards.map((board) => (
                  <option key={board.id} value={board.id}>
                    {board.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <button className="button button-main button-big" disabled={step !== "idle"}>
            {step === "posting" ? "Posting" : "Post pin"}
          </button>
          <p className="quiet">Pins are public. Post only what you made or have permission to share.</p>
        </div>
      </div>
    </form>
  );
}
