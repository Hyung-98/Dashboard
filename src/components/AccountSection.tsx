import { useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import { getAuthErrorMessage } from "@/lib/authErrors";
import { getAuthRedirectUrl } from "@/lib/authRedirect";
import { validatePasswordStrength } from "@/lib/passwordPolicy";
import { useAuthUser } from "@/hooks/useAuthUser";

/**
 * 설정 > 계정.
 * - 체험(익명) 사용자: 이메일을 연결해 데이터를 유지한 채 정식 계정으로 전환한다.
 *   Supabase는 updateUser({ email }) 후 메일 인증을 마치면 같은 user_id를 정식 사용자로 바꾼다.
 * - 정식 사용자: 비밀번호를 설정·변경한다. 체험 계정에서 전환한 직후에는 비밀번호가 없으므로 여기서 정한다.
 */
export function AccountSection() {
  const user = useAuthUser();
  if (!user) return null;

  return (
    <section className="settings-section" style={{ marginBottom: "1.5rem" }}>
      <h2 style={{ fontSize: "1rem", marginBottom: "0.75rem" }}>계정</h2>
      {user.is_anonymous ? (
        <LinkEmailForm pendingEmail={user.new_email ?? null} />
      ) : (
        <>
          <p style={{ marginBottom: "0.75rem" }}>
            로그인 이메일: <strong>{user.email}</strong>
          </p>
          <PasswordForm />
        </>
      )}
    </section>
  );
}

function LinkEmailForm({ pendingEmail }: { pendingEmail: string | null }) {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(pendingEmail);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const normalized = email.trim().toLowerCase();
    if (!normalized) return;
    setLoading(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser(
        { email: normalized },
        { emailRedirectTo: getAuthRedirectUrl() }
      );
      if (updateError) throw updateError;
      setSentTo(normalized);
      setEmail("");
    } catch (err) {
      setError(getAuthErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      <p style={{ marginBottom: "0.75rem" }}>
        지금은 <strong>체험 계정</strong>입니다. 로그아웃하거나 브라우저 데이터를 지우면 입력한 내용에 다시 접근할 수
        없습니다. 이메일을 연결하면 지금까지의 데이터를 그대로 유지한 채 정식 계정으로 전환됩니다.
      </p>
      {error && (
        <div className="error-alert" role="alert" style={{ marginBottom: "1rem" }}>
          {error}
        </div>
      )}
      {sentTo && (
        <div className="message-success" role="status" style={{ marginBottom: "1rem" }}>
          {sentTo} 주소로 인증 메일을 보냈습니다. 메일의 링크를 누르면 정식 계정으로 전환되며, 이후 이 화면에서
          비밀번호를 설정하면 이메일로 로그인할 수 있습니다.
        </div>
      )}
      <div className="form-field">
        <label htmlFor="link-email" className="form-label">
          이메일
        </label>
        <input
          id="link-email"
          type="email"
          className="input-text"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="example@email.com"
          required
          autoComplete="email"
          disabled={loading}
        />
      </div>
      <button type="submit" className="btn-primary" disabled={loading}>
        {loading ? "보내는 중..." : sentTo ? "인증 메일 다시 보내기" : "인증 메일 보내기"}
      </button>
    </form>
  );
}

function PasswordForm() {
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const strengthError = validatePasswordStrength(password);
    if (strengthError) {
      setError(strengthError);
      return;
    }
    if (password !== passwordConfirm) {
      setError("비밀번호가 일치하지 않습니다.");
      return;
    }
    setLoading(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      setMessage("비밀번호가 저장되었습니다. 다음부터 이메일과 이 비밀번호로 로그인할 수 있습니다.");
      setPassword("");
      setPasswordConfirm("");
    } catch (err) {
      setError(getAuthErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      {error && (
        <div className="error-alert" role="alert" style={{ marginBottom: "1rem" }}>
          {error}
        </div>
      )}
      {message && (
        <div className="message-success" role="status" style={{ marginBottom: "1rem" }}>
          {message}
        </div>
      )}
      <div className="form-field">
        <label htmlFor="account-new-password" className="form-label">
          새 비밀번호
        </label>
        <input
          id="account-new-password"
          type="password"
          className="input-text"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="8자 이상, 영문·숫자·특수문자 포함"
          required
          autoComplete="new-password"
          disabled={loading}
        />
      </div>
      <div className="form-field">
        <label htmlFor="account-new-password-confirm" className="form-label">
          비밀번호 확인
        </label>
        <input
          id="account-new-password-confirm"
          type="password"
          className="input-text"
          value={passwordConfirm}
          onChange={(e) => setPasswordConfirm(e.target.value)}
          required
          autoComplete="new-password"
          disabled={loading}
        />
      </div>
      <button type="submit" className="btn-primary" disabled={loading}>
        {loading ? "저장 중..." : "비밀번호 저장"}
      </button>
    </form>
  );
}
