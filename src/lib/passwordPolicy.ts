/** 회원가입과 비밀번호 재설정에서 같은 규칙을 쓰기 위한 비밀번호 강도 검사. */
export function validatePasswordStrength(value: string): string | null {
  if (value.length < 8) return "비밀번호는 8자 이상이어야 합니다.";
  if (!/[a-zA-Z]/.test(value)) return "비밀번호에 영문을 포함해 주세요.";
  if (!/[0-9]/.test(value)) return "비밀번호에 숫자를 포함해 주세요.";
  if (!/[^a-zA-Z0-9]/.test(value)) return "비밀번호에 특수문자를 포함해 주세요.";
  return null;
}
