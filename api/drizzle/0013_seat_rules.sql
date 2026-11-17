ALTER TABLE "tms_bookings" ADD CONSTRAINT "tms_bookings_amounts_check" CHECK ("tms_bookings"."total_amount" >= 0 and "tms_bookings"."deposit_amount" >= 0 and "tms_bookings"."paid_amount" >= 0 and "tms_bookings"."refunded_amount" >= 0);--> statement-breakpoint
ALTER TABLE "tms_bookings" ADD CONSTRAINT "tms_bookings_refund_percent_check" CHECK ("tms_bookings"."refund_percent" between 0 and 100);--> statement-breakpoint
ALTER TABLE "tms_holds" ADD CONSTRAINT "tms_holds_seats_check" CHECK ("tms_holds"."seats" > 0);--> statement-breakpoint
ALTER TABLE "tms_payments" ADD CONSTRAINT "tms_payments_amounts_check" CHECK ("tms_payments"."amount" > 0 and "tms_payments"."paid_amount" >= 0 and "tms_payments"."refunded_amount" >= 0);--> statement-breakpoint
ALTER TABLE "tms_departures" ADD CONSTRAINT "tms_departures_capacity_check" CHECK ("tms_departures"."capacity" > 0 and "tms_departures"."min_participants" between 0 and "tms_departures"."capacity");--> statement-breakpoint
-- The seat rule's second layer: the API locks the departure and counts before it writes
-- (modules/departures/capacity.ts). At commit this counts again under the same lock, so a
-- write that skipped the API's check can't leave a departure with more seats taken than it
-- has. The statuses are SEAT_TAKING in src/db/schema/bookings.ts.
CREATE FUNCTION tms_departure_seats_check() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  target text;
  seats integer;
  taken bigint;
BEGIN
  IF TG_TABLE_NAME = 'tms_departures' THEN
    target := NEW.id;
  ELSIF TG_TABLE_NAME = 'tms_passengers' THEN
    SELECT b.departure_id INTO target FROM tms_bookings b
      WHERE b.id = NEW.booking_id AND b.status IN ('confirmed', 'in_progress', 'completed', 'no_show');
  ELSE
    target := NEW.departure_id;
  END IF;

  IF target IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT d.capacity INTO seats FROM tms_departures d WHERE d.id = target FOR UPDATE;

  SELECT
    (SELECT count(*) FROM tms_passengers p JOIN tms_bookings b ON b.id = p.booking_id
      WHERE b.departure_id = target AND b.status IN ('confirmed', 'in_progress', 'completed', 'no_show'))
    + (SELECT coalesce(sum(h.seats), 0) FROM tms_holds h
      WHERE h.departure_id = target AND h.status = 'active' AND h.expires_at > now())
  INTO taken;

  IF taken > seats THEN
    RAISE EXCEPTION 'Departure % would have % seats taken of its %', target, taken, seats
      USING ERRCODE = 'check_violation', CONSTRAINT = 'tms_departures_seat_count';
  END IF;

  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER tms_holds_seat_count AFTER INSERT OR UPDATE OF seats, status, expires_at, departure_id ON tms_holds
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.status = 'active')
  EXECUTE FUNCTION tms_departure_seats_check();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER tms_bookings_seat_count AFTER INSERT OR UPDATE OF status, departure_id ON tms_bookings
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.status IN ('confirmed', 'in_progress', 'completed', 'no_show'))
  EXECUTE FUNCTION tms_departure_seats_check();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER tms_passengers_seat_count AFTER INSERT OR UPDATE OF booking_id ON tms_passengers
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  EXECUTE FUNCTION tms_departure_seats_check();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER tms_departures_seat_count AFTER UPDATE OF capacity ON tms_departures
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  EXECUTE FUNCTION tms_departure_seats_check();
