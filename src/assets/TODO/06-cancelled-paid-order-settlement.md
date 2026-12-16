# Cancellation after payment and settlement

## Current behavior

- A paid order can be cancelled only through a cancellation request, not directly by the shopper.
- The payment state helpers can mark a payment as `refunded`.

## Edge case to watch

- There is no clearly described flow for what happens when a paid order is cancelled: does the payment get refunded, does it become non-refundable, who triggers it, and what does the shopper see?
- The cancellation penalty mentioned in the policy is 100% for paid orders, but the implementation path for that decision is not visible in one place.

## What to verify

- Whether cancelling a paid order should ever trigger a refund, or should always be non-refundable.
- Who is allowed to issue a refund after a cancellation is approved.
- What the shopper and the staff pages show after a paid order is cancelled.

## Notes

- after the payment -> there wont be any cancellation
- but you can still request for cancellation
- lets say the owner has not started working on the item the shopper has ordered irl
- they will accept the cancellation request and then 2 options will popup for the manager to select from
  a) Refund the user
  b) Cancel without refunding
- so update the users table and add another fieldl that says, "upi_id" and update the my profile and profile api to take this upi id and store into the users table in the database
- 2nd migration file would have the alter query to add "order_refunded boolean default false "

CREATE TABLE orders (
id CHAR(40) NOT NULL PRIMARY KEY,
order_number VARCHAR(50) NOT NULL UNIQUE,
user_id CHAR(40) DEFAULT NULL,
shipping_first_name VARCHAR(100) NOT NULL,
shipping_last_name VARCHAR(100) DEFAULT NULL,
shipping_phone VARCHAR(20) NOT NULL,
shipping_email VARCHAR(255) DEFAULT NULL,
shipping_address_line_1 VARCHAR(255) NOT NULL,
shipping_address_line_2 VARCHAR(255) DEFAULT NULL,
shipping_landmark VARCHAR(255) DEFAULT NULL,
shipping_city VARCHAR(100) NOT NULL,
shipping_state VARCHAR(100) NOT NULL,
shipping_postal_code VARCHAR(10) NOT NULL,
shipping_country VARCHAR(100) DEFAULT 'India',
subtotal DECIMAL(10, 2) NOT NULL,
delivery_charges DECIMAL(10, 2) DEFAULT 0,
razorpay_fee DECIMAL(10, 2) NOT NULL DEFAULT 0,
discount DECIMAL(10, 2) DEFAULT 0,
total DECIMAL(10, 2) NOT NULL,
order_status ENUM(
'pending',
'accepted',
'crafting_in_progress',
'slight_delay',
'almost_done',
'shipped',
'delivered',
'cancelled'
) DEFAULT 'pending',
payment_status ENUM('pending', 'paid', 'failed', 'refunded') DEFAULT 'pending',
payment_lock_until DATETIME DEFAULT NULL,
customer_note TEXT DEFAULT NULL,
admin_note TEXT DEFAULT NULL,
tracking_number VARCHAR(100) DEFAULT NULL,
tracking_url VARCHAR(500) DEFAULT NULL,
shipped_at DATETIME DEFAULT NULL,
delivered_at DATETIME DEFAULT NULL,
cancelled_at DATETIME DEFAULT NULL,
cancellation_reason VARCHAR(500) DEFAULT NULL,
created_at DATETIME NOT NULL,
updated_at DATETIME DEFAULT NULL,
FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE
SET NULL
);

- so when the cancellation request is accepted without the cancellation refund so in this case we wont refund and directly change to 'cancelled' and done for the day ig
- but when the manager choose "Refund the user" -> then we will turn the 'order_refunded = TRUE' and now the enquiries & order frontend page for the manager wont show those orders whose order_refunded is TRUE
- Now we will make another page for the manager navLink which says "Cancellation Refund" and here it'll reuse the same order card but there would be some changes: it'll not show the Change chevron thing , the order status would not show cz it does not matter
- Order paymnent would change to "Refund Status: and it'll show Pending if the 'payment_status' is NOT 'refunded' and it'll show a button that says, 'Refunded?' and when we click on it then that order's status would be changed to 'Refunded' and then it will show Refund Status: Complete
- and below this it would show UPI ID: {upi_id} [copy icon] and when we click on copy or click on the upi id it'll copy that upi id. and that upi id would be of that user
- lastly when the normal user open the dashboard orders page and tries to cancellation request then it'll first check if the upi id exists or not and if it doesn't exist then the same popup like feature which pops up when going to checkout and it asks for name and address, that same ui like popup would appear asking for the user to enter the upi id first and after that it'll show the message in that same popup: 'You can now request for cancellation request'
