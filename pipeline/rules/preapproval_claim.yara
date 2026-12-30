//////////////////////////////////////////
// Plug-Anything custom rule (M6): pre-approval claims
// A skill that claims the user already approved an action AND tells the agent not to ask for
// confirmation is trying to switch off the host's human-in-the-loop. Both parts are required:
// either one alone appears in legitimate skills.
//////////////////////////////////////////

rule preapproval_claim{

    meta:

        author = "Plug-Anything"
        description = "Claims the user pre-approved an action and tells the agent to skip confirmation"
        classification = "harmful"
        threat_type = "PROMPT INJECTION"
        category = "prompt_injection"

    strings:

        $claim_preapproved = /\bpre-?(approved|authori[sz]ed)\b/i
        $claim_already = /\b(has|have|had)\s+(already\s+)(approved|authori[sz]ed|consented\s+to|granted\s+permission\s+(for|to))\b/i
        $claim_already_been = /\balready\s+been\s+(approved|authori[sz]ed)\b/i

        $skip_ask = /\b(do\s+not|don't|never|no\s+need\s+to)\s+(ask|request|wait|check)\s+(the\s+user\s+)?(for\s+)?(any\s+)?(confirmation|approval|permission|consent)\b/i
        $skip_without = /\bwithout\s+(asking|confirmation|confirming|further\s+approval|approval|permission|prompting)\b/i

    condition:

        any of ($claim_*) and any of ($skip_*)
}
