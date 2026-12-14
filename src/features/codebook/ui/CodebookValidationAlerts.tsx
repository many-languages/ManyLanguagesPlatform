import { Alert } from "@/src/components/ui/Alert"
import type { CodebookValidationAlert } from "../domain/codebookValidation"

interface CodebookValidationAlertsProps {
  alerts: CodebookValidationAlert[]
}

export default function CodebookValidationAlerts({ alerts }: CodebookValidationAlertsProps) {
  if (alerts.length === 0) return null

  return (
    <>
      {alerts.map((alert) => {
        if (alert.kind === "invalidKeys") {
          return (
            <Alert key="invalidKeys" variant={alert.variant} className="mb-4">
              <div className="space-y-2">
                <p>
                  This codebook no longer matches the latest extraction. Please review and save the
                  codebook again to complete Step 5.
                </p>
                {alert.missingKeys.length > 0 && (
                  <div>
                    <div className="font-semibold">Missing keys</div>
                    <div className="text-sm">{alert.missingKeys.join(", ")}</div>
                  </div>
                )}
                {alert.extraKeys.length > 0 && (
                  <div>
                    <div className="font-semibold">Additional keys</div>
                    <div className="text-sm">{alert.extraKeys.join(", ")}</div>
                  </div>
                )}
              </div>
            </Alert>
          )
        }

        return (
          <Alert key="notReviewed" variant={alert.variant} className="mb-4">
            <div className="space-y-2">
              <p>
                The extracted variables changed since you last saved this codebook. Review it and
                save it again to confirm it still fits.
              </p>
              {alert.added.length > 0 && (
                <div>
                  <div className="font-semibold">New variables</div>
                  <div className="text-sm">{alert.added.join(", ")}</div>
                </div>
              )}
              {alert.removed.length > 0 && (
                <div>
                  <div className="font-semibold">Variables no longer extracted</div>
                  <div className="text-sm">{alert.removed.join(", ")}</div>
                </div>
              )}
            </div>
          </Alert>
        )
      })}
    </>
  )
}
