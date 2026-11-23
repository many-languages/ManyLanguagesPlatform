"use client"

import Card from "@/src/components/ui/Card"

export default function Step4Instructions() {
  return (
    <Card title="How to validate your study?" collapsible bgColor="bg-base-100" className="mb-6">
      <ol className="list-decimal list-inside space-y-2 text-sm">
        <li>Review the variables extracted from your pilot runs below</li>
        <li>
          Check that every variable you expect from every branch of your study is listed. A branch
          that no pilot run took is missing here, and its variables will not appear in the codebook,
          your feedback or the cleaned results download. If one is missing, go back to step 3 and
          pilot that branch before approving
        </li>
        <li>
          Check the &quot;Diagnostics&quot; tab for any potential issues with your data structure
        </li>
        <li>
          Use the &quot;Run Inspector&quot; tab to drill down into specific participant sessions if
          needed
        </li>
        <li>
          If everything looks correct, click &quot;Approve Extraction&quot; at the bottom to proceed
          to analysis setup
        </li>
      </ol>
    </Card>
  )
}
