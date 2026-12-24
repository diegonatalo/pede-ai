import { BUTTON, LABEL } from "@/components/ui/styles";
import { LIMITS } from "@/lib/store/input";

type Props = { people: number; onChange: (people: number) => void };

/** Quantas pessoas uma comanda cobre, de 1 até o limite. */
export const PeopleStepper = ({ people, onChange }: Props) => (
  <fieldset className="flex flex-col gap-2">
    <legend className={LABEL}>Quantas pessoas nesta comanda?</legend>
    <div className="flex items-center gap-3">
      <button
        type="button"
        className={BUTTON.icon}
        aria-label="Uma pessoa a menos"
        aria-disabled={people <= 1}
        onClick={() => onChange(Math.max(1, people - 1))}
      >
        −
      </button>
      <output className="min-w-10 text-center text-xl font-bold" aria-live="polite">
        {people}
      </output>
      <button
        type="button"
        className={BUTTON.icon}
        aria-label="Uma pessoa a mais"
        aria-disabled={people >= LIMITS.peopleCount}
        onClick={() => onChange(Math.min(LIMITS.peopleCount, people + 1))}
      >
        +
      </button>
      <span className="text-sm text-muted">{people === 2 ? "Um casal, por exemplo" : null}</span>
    </div>
  </fieldset>
);
