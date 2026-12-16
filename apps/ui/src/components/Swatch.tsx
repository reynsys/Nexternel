import { ButtonBase, Tooltip } from "@mui/material";

/** A round colour swatch: a colour sample to pick, not a button of the Look. */
export function Swatch({ colour, label, selected, onClick }: { colour: string; label: string; selected: boolean; onClick: () => void }) {
  return (
    <Tooltip title={label}>
      <ButtonBase
        aria-label={label}
        aria-pressed={selected}
        onClick={onClick}
        sx={(t) => ({
          width: 32,
          height: 32,
          borderRadius: "50%",
          bgcolor: colour,
          outline: selected ? `2px solid ${t.nxScheme.text.main}` : "none",
          outlineOffset: 2,
          "&:hover": { opacity: 0.9 },
        })}
      />
    </Tooltip>
  );
}
