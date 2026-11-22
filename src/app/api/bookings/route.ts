import { NextRequest, NextResponse } from "next/server";
import { desc } from "drizzle-orm";
import { db } from "@/db";
import { bookings } from "@/db/schema";
import { getStaffUser } from "@/lib/auth";
import { tagCurrentVisitorEnquiry } from "@/lib/affiliate/attribution";

// `pg` and the session lookup both need Node.
export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { name, email, phone, service, date, time, level, notes } = body;

    if (!name || !email || !phone || !service || !date || !time) {
      return NextResponse.json(
        { error: "Missing required fields" },
        { status: 400 }
      );
    }

    const [booking] = await db
      .insert(bookings)
      .values({
        clientName: name,
        clientEmail: email,
        clientPhone: phone,
        service,
        date,
        time,
        notes: notes ? `Level: ${level || "Not specified"}\n\n${notes}` : `Level: ${level || "Not specified"}`,
        status: "pending",
        paymentStatus: "unpaid",
      })
      .returning();

    /**
     * Record the booking against a referral, if this visitor came from one.
     *
     * This is what connects a consultation booked today to a payment made in
     * three weeks: the attribution row learns the client's email here, and
     * `attributionByEmail()` can then credit the affiliate even if the client
     * pays from a different device with no cookie.
     *
     * `tagCurrentVisitorEnquiry` never throws and returns null when there is no
     * referral cookie — which is the case for almost every booking — so this
     * line is a no-op for ordinary visitors and can never fail a booking.
     */
    const referral = await tagCurrentVisitorEnquiry({
      channel: "booking",
      name,
      email,
      phone,
    });

    return NextResponse.json({
      success: true,
      booking: {
        id: booking.id,
        service: booking.service,
        date: booking.date,
        time: booking.time,
      },
      // Returned so the confirmation screen can show the reference if the
      // client wants to quote it. Absent for a non-referred booking.
      ...(referral ? { enquiryRef: referral.enquiryRef } : {}),
    });
  } catch (error) {
    console.error("Booking error:", error);
    return NextResponse.json(
      { error: "Failed to create booking" },
      { status: 500 }
    );
  }
}

/**
 * Staff-only list of bookings.
 *
 * THIS ENDPOINT PREVIOUSLY HAD NO AUTHENTICATION. A plain `GET /api/bookings`
 * from anyone on the internet returned every booking in the database — client
 * names, email addresses, phone numbers, services and notes. Nothing in the
 * app called it (the booking form only POSTs), so it was an unused endpoint
 * publishing the client list.
 *
 * It is gated here rather than deleted, because an admin bookings screen is an
 * obvious near-term need and a working authenticated endpoint is more useful
 * than a removed one. `getStaffUser()` is the same check the admin area uses,
 * so a revoked session or a suspended account fails immediately.
 *
 * The 404 rather than a 403 is deliberate: an unauthenticated caller learns
 * nothing about whether this endpoint exists or what it holds.
 */
export async function GET() {
  const user = await getStaffUser();

  if (!user) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  try {
    const allBookings = await db
      .select()
      .from(bookings)
      .orderBy(desc(bookings.createdAt))
      // Previously unbounded. A table that grows forever behind an endpoint
      // with no limit is a slow page today and a timeout eventually.
      .limit(200);

    return NextResponse.json(
      { bookings: allBookings },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Error fetching bookings:", error);
    return NextResponse.json({ error: "Failed to fetch bookings" }, { status: 500 });
  }
}
