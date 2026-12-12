import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Building2, Loader2, ShieldCheck } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ApiError } from "@/shared/api/client";
import { acceptInvite, getInvite, ME_KEY } from "@/shared/auth";
import { toast } from "@/shared/toast";
import { Button } from "@/shared/ui/button";
import { AuthHeading, AuthLayout, FieldLabel, FormError } from "./AuthLayout";
import { authInput, authPrimary } from "./styles";

const MIN = 10;

/** /join/<token>: the invite link a hospital admin sends. The new doctor or nurse sees who
 *  invited them and for which ward, sets a password once, and is signed in. The link then stops
 *  working. Their registration still waits for the superintendent's check. */
export function JoinPage() {
  const { token = "" } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const invite = useQuery({
    queryKey: ["invite", token],
    queryFn: () => getInvite(token),
    retry: false,
  });
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < MIN)
      return setError(`Use at least ${MIN} characters.`);
    if (password !== again) return setError("The two passwords don't match.");
    setError(null);
    setBusy(true);
    try {
      const me = await acceptInvite(token, password);
      queryClient.setQueryData(ME_KEY, me);
      toast(`Welcome to ${me.hospital}, ${me.name}.`, "success", {
        nextScreen: true,
      });
      navigate("/doctor");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not set your password. Check your connection.",
      );
      setBusy(false);
    }
  };

  const footer = (
    <Link
      to="/login?role=doctor"
      className="font-semibold text-primary underline-offset-4 hover:underline"
    >
      Already set up? Sign in
    </Link>
  );

  if (invite.isPending) {
    return (
      <AuthLayout footer={footer}>
        <p className="text-[15px] text-muted-foreground">
          Checking your invite…
        </p>
      </AuthLayout>
    );
  }
  if (!invite.data) {
    return (
      <AuthLayout footer={footer}>
        <AuthHeading title="This link has expired">
          Invite links work once and for 72 hours. Ask your hospital admin or
          medical superintendent to send a new one.
        </AuthHeading>
      </AuthLayout>
    );
  }
  const i = invite.data;
  return (
    <AuthLayout footer={footer}>
      <AuthHeading title="Join your hospital">
        Set a password to finish your account.
      </AuthHeading>
      <div className="mt-7 rounded-2xl bg-accent/60 p-4 text-[14.5px] text-accent-foreground">
        <p className="flex items-center gap-2 font-semibold text-foreground">
          <Building2 className="size-4" aria-hidden /> {i.branch || i.hospital}
        </p>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <dt className="text-muted-foreground">Name</dt>
          <dd>{i.name}</dd>
          <dt className="text-muted-foreground">Role</dt>
          <dd>
            {[i.designation_label, i.ward ?? i.department]
              .filter(Boolean)
              .join(", ")}
          </dd>
          <dt className="text-muted-foreground">Sign in with</dt>
          <dd className="break-all">
            {i.employee_id ? `${i.employee_id} or ${i.email}` : i.email}
          </dd>
          <dt className="text-muted-foreground">Invited by</dt>
          <dd>{i.invited_by}</dd>
        </dl>
      </div>
      <form
        onSubmit={(e) => void submit(e)}
        className="mt-6 flex flex-col gap-4"
        noValidate
      >
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="password" hint={`${MIN}+ characters`}>
            New password
          </FieldLabel>
          <input
            id="password"
            type="password"
            autoComplete="new-password"
            className={authInput}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="again">Type it again</FieldLabel>
          <input
            id="again"
            type="password"
            autoComplete="new-password"
            className={authInput}
            value={again}
            onChange={(e) => setAgain(e.target.value)}
          />
        </div>
        {error && <FormError>{error}</FormError>}
        <Button type="submit" className={`${authPrimary} mt-1`} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" aria-hidden /> : null} Set
          password and sign in <ArrowRight aria-hidden />
        </Button>
        <p className="flex items-start gap-2 text-[13px] text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          Until your medical superintendent checks your registration, you can
          read your patients but not send a discharge.
        </p>
      </form>
    </AuthLayout>
  );
}
