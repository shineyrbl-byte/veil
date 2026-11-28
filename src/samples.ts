// Realistic documents people really paste into AI chatbots. All names and numbers are invented.
export interface Sample { id: string; label: string; emoji: string; task: string; text: string }

export const SAMPLES: Sample[] = [
  {
    id: "discharge",
    label: "Hospital discharge",
    emoji: "🏥",
    task: "Explain this discharge summary in plain words, and list exactly what I need to do at home.",
    text: `KASTURBA MEDICAL CENTRE, MANGALURU
DISCHARGE SUMMARY

Patient: Ananya Rao    UHID: KMC-448812    DOB: 14/03/1998
Address: Flat 3B, Lakshmi Residency, Bejai Main Road, Mangaluru 575004
Admitted: 2 Nov 2026    Discharged: 6 Nov 2026
Consultant: Dr. Meera Iyer (Gastroenterology)

Diagnosis: Acute calculous cholecystitis with mild hepatic derangement. Underwent laparoscopic cholecystectomy on 3 Nov 2026. Post-op course uneventful.

Medication on discharge:
1. Tab. Pantoprazole 40 mg OD before breakfast x 14 days
2. Tab. Paracetamol 650 mg SOS (max 3/day)
3. Tab. Ursodeoxycholic acid 300 mg BD x 1 month

Advice: Low-fat diet for 6 weeks. Avoid lifting >5 kg for 4 weeks. Wound care: keep dry, dressing change on day 5. Review in OPD with LFT on 20 Nov 2026. Return immediately if fever >38.5°C, jaundice, or wound discharge.

Emergency contact: Ravi Rao (father) +91 98450 12345
Insurance: Star Health, Policy No. SH-2291-77310`,
  },
  {
    id: "notice",
    label: "Rental notice",
    emoji: "🏠",
    task: "Is this notice fair? What are my options, and what should I reply?",
    text: `NOTICE TO VACATE

To: Mr. Kabir Malhotra
Flat 702, Sea Breeze Apartments, Panaji, Goa 403001
Date: 18 Nov 2026

Dear Mr. Malhotra,

As per clause 9 of the leave and licence agreement dated 1 June 2026 (Ref: SB/LL/0702), you are hereby given notice to vacate the above premises on or before 30 Nov 2026, as the owner requires the flat for personal use.

The security deposit of ₹60,000 will be refunded after deducting ₹18,500 towards repainting and ₹7,200 towards pending maintenance, subject to inspection.

Please contact me at sunita.desai.legal@gmail.com or +91 98220 44871 to arrange handover.

Regards,
Adv. Sunita Desai
On behalf of Mrs. Priya Kamat (Owner)`,
  },
  {
    id: "hr",
    label: "Workplace complaint",
    emoji: "💼",
    task: "Help me rewrite this complaint so it's calm, factual and professional.",
    text: `To HR (hr@northwind-analytics.com),

I'm Neha Kulkarni, Employee ID NW-20417, Data team, reporting to Arjun Mehta.

On 12 Nov 2026 in the sprint review, Arjun shouted at me in front of the whole team and said my work was "useless" and that "people like me" shouldn't be in tech. This is the third time since September. On 3 Oct 2026 he removed me from the client project without explanation and gave my work to Rohan Sethi, who then presented it as his own.

I have screenshots of Slack messages from 14 Oct 2026. Sana Qureshi was present on 12 Nov and can confirm what happened.

I'm honestly scared of retaliation and I don't know what to do. My phone is +91 99001 23456.

Neha`,
  },
  {
    id: "bank",
    label: "Bank dispute",
    emoji: "🏦",
    task: "Write a firm complaint to the bank asking for a refund, and tell me where to escalate if they refuse.",
    text: `Account holder: Rahul Menon
Account No. 50100245873311, HDFC Bank, Koramangala branch
Card ending 4417
Email: rahul.menon.blr@outlook.com

On 9 Nov 2026 I noticed three debit card transactions I did not make: Rs. 14,999 at "ELECTRO-HUB ONLINE" on 8 Nov 2026 at 11:42 PM, Rs. 9,450 and Rs. 6,200 at "QUICKPAY*GAMESTORE" on 9 Nov 2026 at 12:15 AM. My card was with me at home in Bengaluru the whole time.

I called customer care on 9 Nov 2026 at 8:10 AM, the card was blocked, and I was given complaint reference CRN-77120934. It has been 10 days and I have not received any update or refund.`,
  },
];
