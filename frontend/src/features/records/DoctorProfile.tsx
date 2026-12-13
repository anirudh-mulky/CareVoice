import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, FolderHeart, Send } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FieldMic } from "@/shared/FieldMic";
import { Button } from "@/shared/ui/button";
import { getProfile, removePost, sendPost, staffFileUrl } from "./api";
import { SummaryPages } from "./SummaryPages";

const MAX_BYTES = 10_000_000;
const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp";
const when = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });

const base64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("Could not read that file."));
    reader.readAsDataURL(file);
  });

/** The patient's profile as the doctor sees it: send a note or report, and what was sent before. */
export function DoctorProfile({ dischargeId }: { dischargeId: string }) {
  const queries = useQueryClient();
  const profile = useQuery({ queryKey: ["profile", dischargeId], queryFn: () => getProfile(dischargeId) });
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const refresh = () => queries.invalidateQueries({ queryKey: ["profile", dischargeId] });

  const send = useMutation({
    mutationFn: async () =>
      sendPost(dischargeId, {
        text: text.trim(),
        file: file ? { name: file.name, content_base64: await base64(file) } : null,
      }),
    onSuccess: () => {
      setText("");
      setFile(null);
      if (picker.current) picker.current.value = "";
      return refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (postId: string) => removePost(dischargeId, postId),
    onSuccess: () => {
      setRemoving(null);
      return refresh();
    },
  });

  if (!profile.data) return null;
  const { patient_name, can_post, posts, stays } = profile.data;
  const tooLarge = file !== null && file.size > MAX_BYTES;
  const earlier = stays.filter((s) => s.discharge_id !== dischargeId);
  const pages = stays.find((s) => s.discharge_id === dischargeId)?.summary_pages ?? [];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    send.mutate();
  };

  return (
    <section
      aria-labelledby="profile-title"
      className="flex flex-col gap-4 rounded-[22px] bg-white p-5 shadow-[0_1px_2px_rgb(0_0_0/0.04)] sm:p-6"
    >
      <div>
        <h2 id="profile-title" className="flex items-center gap-2 text-[18px] font-semibold">
          <FolderHeart className="size-5 text-foreground/70" aria-hidden /> Patient profile
        </h2>
        <p className="mt-1 text-[14.5px] text-foreground/75">
          What you send here is saved under {patient_name}&apos;s records, across every stay.
        </p>
      </div>

      {pages.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-[15px] font-semibold">Discharge summary</h3>
          <p className="text-[14px] text-foreground/65">
            The pages photographed at discharge. The patient sees them on their profile too.
          </p>
          <SummaryPages pages={pages} urlOf={(id) => staffFileUrl(dischargeId, id)} label="Discharge summary page" />
        </div>
      )}

      {can_post && (
        <form onSubmit={submit} className="flex flex-col gap-3">
          <div className="flex items-start gap-2">
            <textarea
              aria-label="Note to the patient"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={2000}
              rows={3}
              placeholder="A note, in English. It is translated for the patient."
              className="min-w-0 flex-1 rounded-xl border border-black/10 bg-background px-3.5 py-2.5 text-[15px] outline-none focus:border-primary"
            />
            <FieldMic label="Speak the note" onValue={(spoken) => setText((t) => (t ? `${t} ${spoken}` : spoken))} />
          </div>
          <input
            ref={picker}
            type="file"
            accept={ACCEPT}
            aria-label="Report or scan (PDF or photo)"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="text-[14px] file:mr-3 file:rounded-full file:border-0 file:bg-accent file:px-4 file:py-2 file:font-semibold file:text-primary"
          />
          {tooLarge && (
            <p role="alert" className="text-[14px] text-destructive">
              That file is too large (10 MB at most).
            </p>
          )}
          {send.isError && (
            <p role="alert" className="text-[14px] text-destructive">
              {send.error.message}
            </p>
          )}
          <Button type="submit" className="w-fit" disabled={send.isPending || tooLarge || (!text.trim() && !file)}>
            <Send aria-hidden /> Send to patient
          </Button>
        </form>
      )}

      {posts.length > 0 && (
        <ul aria-label="Sent to the patient" className="flex flex-col divide-y divide-black/[0.06]">
          {posts.map((p) => (
            <li key={p.id} className="flex flex-col gap-1.5 py-3 first:pt-0 last:pb-0">
              <p className="text-[13.5px] text-foreground/65">
                {when.format(new Date(p.at))} · {p.doctor}
              </p>
              {p.text_en && <p className="text-[15px] leading-snug whitespace-pre-line">{p.text_en}</p>}
              {p.file && (
                <a
                  href={staffFileUrl(dischargeId, p.id)}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1.5 text-[14.5px] font-medium text-primary hover:underline"
                >
                  <FileText className="size-4" aria-hidden /> {p.file.name}
                </a>
              )}
              {can_post && (
                <button
                  type="button"
                  disabled={remove.isPending}
                  onClick={() => (removing === p.id ? remove.mutate(p.id) : setRemoving(p.id))}
                  className="w-fit text-[13.5px] font-medium text-destructive underline-offset-4 hover:underline"
                >
                  {removing === p.id ? "Tap again to remove it from the patient" : "Remove"}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {earlier.length > 0 && (
        <div>
          <h3 className="text-[14.5px] font-semibold">Other stays</h3>
          <ul className="mt-1.5 flex flex-col gap-1 text-[14.5px]">
            {earlier.map((s) => (
              <li key={s.discharge_id}>
                <Link to={`/doctor/patients/${s.discharge_id}`} className="text-primary hover:underline">
                  {when.format(new Date(s.discharged_on))} · {s.name}
                </Link>{" "}
                <span className="text-foreground/65">{s.doctor}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
