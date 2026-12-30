"use client";
import { cn } from "@repo/design-system/lib/utils";
import { useTranslations } from "@repo/i18n";
import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import type { ChangeEvent } from "react";

interface QuantityInputBasicProps {
  quantity: number;
  min?: number;
  max?: number | null;
  step?: number;
  disabled?: boolean;
  onChange: (quantity: number) => void;
  className?: string;
}

const QuantityInputBasic = ({
  className,
  disabled = false,
  max = null,
  min = 1,
  onChange,
  quantity,
  step = 1,
}: QuantityInputBasicProps) => {
  const quantityLabel = useTranslations("web.product");
  const t = useTranslations("web.accessibility");
  // What the shopper is typing; the field shows the quantity otherwise.
  const [draft, setDraft] = useState<string | null>(null);
  const inputValue = draft ?? quantity.toString();

  const handleDecrease = () => {
    if (quantity - step >= min) {
      onChange(quantity - step);
    }
  };

  const handleIncrease = () => {
    if (max === null || quantity + step <= max) {
      onChange(quantity + step);
    }
  };

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    // Allow any input including empty string during editing
    setDraft(e.target.value);

    // If the input is a valid number, update the parent component
    const value = Math.trunc(e.target.valueAsNumber);
    if (value >= min && (max === null || value <= max)) {
      onChange(value);
    }
  };

  const handleBlur = () => {
    // When the field loses focus, bring the typed value into range
    const value = Math.trunc(Number(inputValue));
    setDraft(null);
    if (Number.isNaN(value) || value < min) {
      onChange(min);
    } else {
      onChange(max === null ? value : Math.min(value, max));
    }
  };

  return (
    <div
      className={cn(
        "inline-flex cursor-pointer rounded-lg shadow-black/5 shadow-xs",
        className
      )}
    >
      <button
        type="button"
        className={cn(
          "flex cursor-pointer items-center justify-center rounded-s-lg border px-3 py-1 hover:bg-muted-foreground/10 focus-visible:z-10 disabled:cursor-not-allowed disabled:opacity-50",
          disabled && "pointer-events-none"
        )}
        onClick={handleDecrease}
        disabled={disabled || quantity <= min}
        aria-label={t("decrease")}
      >
        <Minus size={16} strokeWidth={2} aria-hidden="true" />
      </button>
      <input
        type="text"
        value={inputValue}
        onChange={handleInputChange}
        onBlur={handleBlur}
        className="w-12 border-y px-2 py-1 text-center font-mono outline-none"
        min={min}
        max={max ?? undefined}
        disabled={disabled}
        aria-label={quantityLabel("quantity")}
      />
      <button
        type="button"
        className={cn(
          "flex cursor-pointer items-center justify-center rounded-e-lg border px-3 py-1 hover:bg-muted-foreground/10 focus-visible:z-10 disabled:cursor-not-allowed disabled:opacity-50",
          disabled && "pointer-events-none"
        )}
        onClick={handleIncrease}
        disabled={disabled || (max !== null && quantity >= max)}
        aria-label={t("increase")}
      >
        <Plus size={16} strokeWidth={2} aria-hidden="true" />
      </button>
    </div>
  );
};

export default QuantityInputBasic;
