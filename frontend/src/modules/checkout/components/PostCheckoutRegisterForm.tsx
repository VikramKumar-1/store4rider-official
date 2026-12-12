import React, { useState, useEffect, useId } from "react";
import {
  useRegister,
  useLogin,
  useForgotPassword,
  useSendRegisterOtp,
  useResetPasswordWithOtp,
} from "@/core/hooks/useAuth";
import { apiClient } from "@/core/api/client";
import { CheckCircleIcon, XCircleIcon } from "@heroicons/react/24/solid";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { EmailOtpVerificationStep } from "@/modules/auth/components/EmailOtpVerificationStep";
import { OtpCodeInput } from "@/modules/auth/components/OtpCodeInput";

const getPasswordChecks = (value: string) => {
  const hasMinLength = value.length >= 8;
  const hasNumber = /\d/.test(value);
  const hasUpperAndLowerCase = /[A-Z]/.test(value) && /[a-z]/.test(value);
  const hasSymbol = /[^A-Za-z0-9\s]/.test(value);
  return {
    hasMinLength,
    hasNumber,
    hasUpperAndLowerCase,
    hasSymbol,
    isValid: hasMinLength && hasNumber && hasUpperAndLowerCase && hasSymbol,
  };
};

const ValidationItem = ({ isValid, text }: { isValid: boolean; text: string }) => (
  <div className="flex items-center gap-2 mb-1">
    {isValid ? (
      <CheckCircleIcon className="w-4 h-4 text-emerald-500 flex-shrink-0" aria-hidden="true" />
    ) : (
      <XCircleIcon className="w-4 h-4 text-neutral-300 flex-shrink-0" aria-hidden="true" />
    )}
    <span className={`text-[10px] ${isValid ? "text-emerald-700 font-medium" : "text-neutral-500"}`}>
      {text}
    </span>
  </div>
);

export interface PostCheckoutRegisterProps {
  email: string;
  name: string;
  phone?: string;
  countryCode?: string;
  shippingAddress?: {
    street: string;
    city: string;
    state: string;
    pincode: string;
    country: string;
    isDefault?: boolean;
  };
}

export function PostCheckoutRegisterForm({
  email,
  name,
  phone,
  shippingAddress,
}: PostCheckoutRegisterProps) {
  const [password, setPassword] = useState("");
  const [isExistingAccount, setIsExistingAccount] = useState(false);
  const [isChecking, setIsChecking] = useState(true);
  const [resetSent, setResetSent] = useState(false);
  const [resetCooldownSeconds, setResetCooldownSeconds] = useState(0);
  const [resetOtp, setResetOtp] = useState("");
  const [resetPassword, setResetPassword] = useState("");
  const [resetError, setResetError] = useState("");

  const [step, setStep] = useState<"details" | "otp">("details");
  const [otp, setOtp] = useState("");
  const [otpError, setOtpError] = useState("");
  const [sendError, setSendError] = useState("");
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [otpSentEmail, setOtpSentEmail] = useState<string | null>(null);
  const [otpExpiresAt, setOtpExpiresAt] = useState<number>(0);

  const emailFieldId = useId();
  const passwordFieldId = useId();
  const resetOtpFieldId = useId();
  const resetPasswordFieldId = useId();

  const sendOtpMutation = useSendRegisterOtp();
  const registerMutation = useRegister({ disableRedirect: true });
  const loginMutation = useLogin({ disableRedirect: true });
  const forgotMutation = useForgotPassword({ silentToast: true });
  const resetOtpMutation = useResetPasswordWithOtp({ disableRedirect: true });
  const router = useRouter();

  const normalizedEmail = (email || "").trim().toLowerCase();

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  useEffect(() => {
    if (resetCooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setResetCooldownSeconds((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resetCooldownSeconds]);

  const handleForgotPassword = (e: React.MouseEvent) => {
    e.preventDefault();
    if (!email || forgotMutation.isPending || resetCooldownSeconds > 0) return;
    setResetError("");
    forgotMutation.mutate(
      { email },
      {
        onSuccess: () => {
          setResetSent(true);
          setResetOtp("");
          setResetCooldownSeconds(60);
          toast.success(`6-digit password reset OTP sent to ${email}`);
        },
        onError: (err: any) => {
          const message = err.response?.data?.error || "Failed to send verification OTP";
          setResetError(message);
          toast.error(message);
        },
      }
    );
  };

  // Password validation checks for the UI checklist
  const {
    hasMinLength,
    hasNumber,
    hasUpperAndLowerCase,
    hasSymbol,
    isValid: isPasswordValid,
  } = getPasswordChecks(password);
  const resetPasswordChecks = getPasswordChecks(resetPassword);

  useEffect(() => {
    setStep("details");
    setOtp("");
    setOtpError("");
    setSendError("");
    setOtpSentEmail(null);
    setOtpExpiresAt(0);
    setCooldownSeconds(0);
    setResetSent(false);
    setResetOtp("");
    setResetPassword("");
    setResetError("");
    setResetCooldownSeconds(0);
    setIsChecking(true);

    let mounted = true;
    const checkEmail = async () => {
      try {
        const res = await apiClient.post("/auth/check-email", { email });
        if (mounted) {
          setIsExistingAccount(res.data?.data?.exists || false);
        }
      } catch {
        // Fallback to non-existing if check fails
      } finally {
        if (mounted) setIsChecking(false);
      }
    };
    checkEmail();
    return () => {
      mounted = false;
    };
  }, [email]);

  useEffect(() => {
    if (registerMutation.isSuccess || loginMutation.isSuccess) {
      const timer = setTimeout(() => {
        router.push("/account/orders");
      }, 800);
      return () => clearTimeout(timer);
    }
  }, [registerMutation.isSuccess, loginMutation.isSuccess, router]);

  const buildSanitizedRegistrationNames = () => {
    const sanitizePart = (str: string) => str.replace(/[^a-zA-Z\s\-']/g, "").trim();
    const cleanedFullName = sanitizePart(name || "");
    const nameParts = cleanedFullName ? cleanedFullName.split(/\s+/) : [];
    let firstName = nameParts[0] || "";
    const lastName = nameParts.length > 1 ? nameParts.slice(1).join(" ") : "";

    if (!firstName || firstName.length < 2) {
      const emailPrefix = sanitizePart((email || "").split("@")[0] || "");
      firstName = emailPrefix.length >= 2 ? emailPrefix.slice(0, 50) : "Rider";
    }

    return { firstName, lastName };
  };

  const requestOtp = (sourceStep: "details" | "otp" = step) => {
    setOtpError("");
    setSendError("");
    sendOtpMutation.mutate(
      { email: normalizedEmail },
      {
        onSuccess: (res: any) => {
          const ttlSec = Number(res?.data?.expiresInSeconds || 600);
          const cooldownSec = Number(res?.data?.cooldownSeconds || 60);
          setOtpSentEmail(normalizedEmail);
          setOtpExpiresAt(Date.now() + ttlSec * 1000);
          setOtp("");
          setCooldownSeconds(cooldownSec);
          setStep("otp");
        },
        onError: (err: any) => {
          const message = err?.response?.data?.error || "Failed to send verification code. Please try again.";
          if (sourceStep === "otp") {
            setOtpError(message);
          } else {
            setSendError(message);
          }
        },
      }
    );
  };

  const loginUserAndSyncCheckout = (loginPassword: string) => {
    const trimmedName = (name || "").trim();
    const nameParts = trimmedName ? trimmedName.split(/\s+/) : [];
    const checkoutFirstName = nameParts[0] || "";
    const checkoutLastName = nameParts.length > 1 ? nameParts.slice(1).join(" ") : "";

    loginMutation.mutate(
      { email, password: loginPassword },
      {
        onSuccess: async () => {
          if (checkoutFirstName) {
            try {
              await apiClient.put("/users/me", {
                firstName: checkoutFirstName,
                lastName: checkoutLastName,
              });
            } catch {}
          }
          if (shippingAddress && shippingAddress.street) {
            try {
              await apiClient.post("/users/me/addresses", {
                ...shippingAddress,
                isDefault: true,
              });
            } catch {}
          }
        },
      }
    );
  };

  const handleResetPasswordWithOtp = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanOtp = resetOtp.replace(/\D/g, "");
    if (cleanOtp.length !== 6) {
      setResetError("Please enter the 6-digit OTP sent to your email.");
      return;
    }
    if (!resetPasswordChecks.isValid) {
      setResetError("Please choose a stronger password meeting all requirements below.");
      return;
    }

    setResetError("");
    resetOtpMutation.mutate(
      {
        email: normalizedEmail,
        otp: cleanOtp,
        password: resetPassword,
      },
      {
        onSuccess: () => {
          setResetSent(false);
          loginUserAndSyncCheckout(resetPassword);
        },
        onError: (err: any) => {
          setResetError(
            err?.response?.data?.error || "Invalid or expired OTP. Please check and try again."
          );
        },
      }
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return;

    if (isExistingAccount) {
      loginUserAndSyncCheckout(password);
      return;
    }

    if (!isPasswordValid) return;

    if (otpSentEmail === normalizedEmail && Date.now() < otpExpiresAt) {
      setOtpError("");
      setStep("otp");
      return;
    }

    requestOtp();
  };

  const handleVerifyAndRegister = () => {
    const { firstName, lastName } = buildSanitizedRegistrationNames();

    let cleanPhone = (phone || "").trim();
    if (cleanPhone && !cleanPhone.startsWith("+")) {
      cleanPhone = `+91${cleanPhone}`;
    }

    setOtpError("");
    registerMutation.mutate(
      {
        email: normalizedEmail,
        password,
        firstName,
        lastName: lastName || undefined,
        phone: cleanPhone || undefined,
        otp,
      },
      {
        onSuccess: async () => {
          if (shippingAddress && shippingAddress.street) {
            try {
              await apiClient.post("/users/me/addresses", {
                ...shippingAddress,
                isDefault: true,
              });
            } catch {}
          }
        },
        onError: (err: any) => {
          setOtpError(err?.response?.data?.error || "Verification failed. Please try again.");
        },
      }
    );
  };

  if (isChecking) {
    return (
      <div className="w-full max-w-sm mt-1 mb-4 bg-white border border-neutral-200 p-4 shadow-xs text-left flex items-center justify-center h-[180px]">
        <div className="w-5 h-5 border-2 border-brand border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  if (registerMutation.isSuccess || loginMutation.isSuccess) {
    return (
      <div className="w-full max-w-sm mt-1 mb-4 bg-white border border-emerald-200 p-4 shadow-xs text-left h-[200px] flex flex-col items-center justify-center animate-in fade-in duration-300">
        <div className="w-10 h-10 rounded-full bg-emerald-50 text-emerald-500 flex items-center justify-center mb-3">
          <CheckCircleIcon className="w-6 h-6" />
        </div>
        <h3 className="text-emerald-800 font-bold text-xs tracking-wide uppercase mb-1">
          {loginMutation.isSuccess ? "Logged In Successfully!" : "Account Created!"}
        </h3>
        <div className="flex items-center gap-2 mt-2 text-neutral-500 text-xs font-medium">
          <div className="w-3.5 h-3.5 border-2 border-brand border-t-transparent rounded-full animate-spin"></div>
          Redirecting to your orders...
        </div>
      </div>
    );
  }

  if (!isExistingAccount && step === "otp") {
    return (
      <div className="w-full max-w-sm mt-1 mb-4 bg-white border border-neutral-200 p-4 sm:p-5 shadow-xs text-left">
        <EmailOtpVerificationStep
          email={normalizedEmail}
          otp={otp}
          onOtpChange={(val) => {
            setOtp(val);
            if (otpError) setOtpError("");
          }}
          onSubmitOtp={handleVerifyAndRegister}
          onResendOtp={() => {
            if (cooldownSeconds <= 0) requestOtp("otp");
          }}
          onBack={() => {
            setOtpError("");
            setStep("details");
          }}
          cooldownSeconds={cooldownSeconds}
          isSubmitting={registerMutation.isPending}
          isResending={sendOtpMutation.isPending}
          errorMessage={otpError}
          backLabel="Edit password"
          submitLabel="Verify & Track Order"
          compact
        />
      </div>
    );
  }

  if (isExistingAccount && resetSent) {
    return (
      <div className="w-full max-w-sm mt-1 mb-4 bg-white border border-neutral-200 p-4 sm:p-5 shadow-xs text-left">
        <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-900 mb-1">
          Reset Password
        </h3>
        <p className="text-[11px] text-neutral-500 mb-3 leading-normal">
          Enter the 6-digit OTP sent to <strong className="text-neutral-800">{email}</strong> and set a new password.
        </p>

        <form noValidate onSubmit={handleResetPasswordWithOtp} className="flex flex-col gap-3">
          {resetError && (
            <div role="alert" className="bg-red-50 border border-red-100 p-2 rounded text-red-800 text-[11px] font-medium">
              {resetError}
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor={resetOtpFieldId}
                className="text-[10px] font-bold uppercase tracking-wider text-neutral-700 block"
              >
                6-Digit OTP *
              </label>
              <button
                type="button"
                onClick={handleForgotPassword}
                disabled={forgotMutation.isPending || resetCooldownSeconds > 0}
                className="text-[10px] font-bold text-brand hover:underline cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {forgotMutation.isPending
                  ? "Sending..."
                  : resetCooldownSeconds > 0
                  ? `Resend in ${resetCooldownSeconds}s`
                  : "Resend OTP"}
              </button>
            </div>
            <OtpCodeInput
              id={resetOtpFieldId}
              value={resetOtp}
              onChange={(val) => {
                setResetOtp(val);
                if (resetError) setResetError("");
              }}
              length={6}
              hasError={Boolean(resetError)}
              disabled={resetOtpMutation.isPending || loginMutation.isPending}
              autoFocus
            />
          </div>

          <div>
            <label
              htmlFor={resetPasswordFieldId}
              className="text-[10px] font-bold uppercase tracking-wider text-neutral-700 mb-0.5 block"
            >
              New Password *
            </label>
            <input
              id={resetPasswordFieldId}
              type="password"
              autoComplete="new-password"
              value={resetPassword}
              onChange={(e) => {
                setResetPassword(e.target.value);
                if (resetError) setResetError("");
              }}
              placeholder="Min 8 characters"
              required
              className="w-full border border-neutral-300 focus:border-brand px-3 py-2 text-base md:text-xs text-neutral-900 focus:outline-none rounded-none transition-colors"
            />
          </div>

          <div className="bg-neutral-50 p-2.5 rounded border border-neutral-100">
            <ValidationItem isValid={resetPasswordChecks.hasMinLength} text="Minimum 8 characters" />
            <ValidationItem isValid={resetPasswordChecks.hasNumber} text="Must contain at least 1 number" />
            <ValidationItem
              isValid={resetPasswordChecks.hasUpperAndLowerCase}
              text="Must contain capital and lowercase letters"
            />
            <ValidationItem isValid={resetPasswordChecks.hasSymbol} text="Must contain at least 1 special character" />
          </div>

          <button
            type="submit"
            disabled={
              resetOtpMutation.isPending ||
              loginMutation.isPending ||
              resetOtp.replace(/\D/g, "").length !== 6 ||
              !resetPasswordChecks.isValid
            }
            className="w-full bg-neutral-900 hover:bg-black text-white min-h-[44px] text-[11px] font-bold uppercase tracking-wider py-2.5 transition-colors disabled:opacity-50 rounded-none cursor-pointer"
          >
            {resetOtpMutation.isPending
              ? "Resetting..."
              : loginMutation.isPending
              ? "Logging in..."
              : "Reset Password & Log In"}
          </button>

          <button
            type="button"
            onClick={() => {
              setResetSent(false);
              setResetError("");
            }}
            className="text-[11px] font-semibold text-neutral-500 hover:text-neutral-800 text-center cursor-pointer"
          >
            &larr; Back to Sign In
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="w-full max-w-sm mt-1 mb-4 bg-white border border-neutral-200 p-4 sm:p-5 shadow-xs text-left">
      <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-900 mb-1">
        {isExistingAccount ? "Sign In & Track" : "Track Your Order"}
      </h3>
      <p className="text-[11px] text-neutral-500 mb-3 leading-normal">
        {isExistingAccount
          ? "This email is already registered. Please sign in to track your order."
          : "Create an account to easily track this order. We'll verify your email with a quick 6-digit OTP."}
      </p>

      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-2.5">
        {sendError && (
          <div role="alert" className="bg-red-50 border border-red-100 p-2 rounded text-red-800 text-[11px] font-medium">
            {sendError}
          </div>
        )}

        {loginMutation.isError && (
          <div role="alert" className="bg-red-50 border border-red-100 p-2 rounded text-red-800 text-[11px] font-medium">
            {(loginMutation.error as any)?.response?.data?.error || "Invalid credentials. Please verify your password."}
          </div>
        )}

        <div>
          <label
            htmlFor={emailFieldId}
            className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 mb-0.5 block"
          >
            Email (Auto-linked for tracking)
          </label>
          <input
            id={emailFieldId}
            type="email"
            value={email}
            disabled
            className="w-full border border-neutral-200 bg-neutral-100 px-3 py-2 text-base md:text-xs text-neutral-600 rounded-none cursor-not-allowed"
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-0.5">
            <label
              htmlFor={passwordFieldId}
              className="text-[10px] font-bold uppercase tracking-wider text-neutral-700 block"
            >
              {isExistingAccount ? "Enter Password *" : "Set a Password *"}
            </label>
            {isExistingAccount && (
              <button
                type="button"
                onClick={handleForgotPassword}
                disabled={forgotMutation.isPending || resetCooldownSeconds > 0}
                className="text-[10px] font-semibold text-brand hover:underline cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {forgotMutation.isPending
                  ? "Sending link..."
                  : resetCooldownSeconds > 0
                  ? `Link sent (${resetCooldownSeconds}s)`
                  : "Forgot password?"}
              </button>
            )}
          </div>
          <input
            id={passwordFieldId}
            type="password"
            autoComplete={isExistingAccount ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={isExistingAccount ? "Your password" : "Min 8 characters"}
            required
            className="w-full border border-neutral-300 focus:border-brand px-3 py-2 text-base md:text-xs text-neutral-900 focus:outline-none rounded-none transition-colors"
          />
        </div>

        {!isExistingAccount && (
          <div className="bg-neutral-50 p-2.5 rounded border border-neutral-100">
            <ValidationItem isValid={hasMinLength} text="Minimum 8 characters" />
            <ValidationItem isValid={hasNumber} text="Must contain at least 1 number" />
            <ValidationItem isValid={hasUpperAndLowerCase} text="Must contain capital and lowercase letters" />
            <ValidationItem isValid={hasSymbol} text="Must contain at least 1 special character" />
          </div>
        )}

        <button
          type="submit"
          disabled={
            sendOtpMutation.isPending ||
            registerMutation.isPending ||
            loginMutation.isPending ||
            !password ||
            (!isExistingAccount && !isPasswordValid)
          }
          className="w-full bg-neutral-900 hover:bg-black text-white min-h-[44px] text-[11px] font-bold uppercase tracking-wider py-2.5 transition-colors disabled:opacity-50 rounded-none cursor-pointer"
        >
          {isExistingAccount
            ? loginMutation.isPending
              ? "Logging in..."
              : "Log In & Track Order"
            : sendOtpMutation.isPending
              ? "Sending OTP..."
              : "Verify Email & Create Account"}
        </button>
      </form>
    </div>
  );
}
