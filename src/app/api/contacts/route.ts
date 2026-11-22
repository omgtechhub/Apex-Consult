import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { contacts } from "@/db/schema";
import { tagCurrentVisitorEnquiry } from "@/lib/affiliate/attribution";

// The referral cookie is read with `node:crypto` to verify its signature.
export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { name, email, phone, service, message } = body;

    if (!name || !email || !message) {
      return NextResponse.json(
        { error: "Name, email, and message are required" },
        { status: 400 }
      );
    }

    const [contact] = await db
      .insert(contacts)
      .values({ name, email, phone, service, message })
      .returning();

    /**
     * Tie this enquiry to a referral, if the visitor arrived on one.
     *
     * The important side effect is that the attribution row learns the
     * client's email address. That is what lets a payment made weeks later —
     * from another device, with no cookie — still be credited to the affiliate
     * who introduced them.
     *
     * Deliberately AFTER the contact has been saved, and deliberately unable to
     * fail the request: `tagCurrentVisitorEnquiry` swallows its own errors and
     * returns null when there is no referral cookie, which is the case for
     * almost every enquiry. The business needs the enquiry; the attribution is
     * bookkeeping that an admin can repair by hand.
     */
    const referral = await tagCurrentVisitorEnquiry({
      channel: "contact",
      name,
      email,
      phone,
    });

    return NextResponse.json({
      success: true,
      id: contact.id,
      ...(referral ? { enquiryRef: referral.enquiryRef } : {}),
    });
  } catch (error) {
    console.error("Contact error:", error);
    return NextResponse.json({ error: "Failed to submit contact" }, { status: 500 });
  }
}
