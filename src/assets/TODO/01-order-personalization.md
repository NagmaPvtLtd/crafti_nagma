We are now implementing the product personalization so check the current database table for the personalization and then decide whether this table is of any use or we have to ditch it , the workflow below will decide whether we need new migration to create new table or make changes

we want to make it so that when we go to the edit mode,

at the end there would be another section named personalization and it would show these options:

Choose Personalization Style:
[ ] Text [ ] Date

Is personalization required to place order?
[ ] Yes [ ] No

then we save the variant

now in the public product page above the add to cart wala div, it'll show a div saying, 'Personalize your Product !' and when we click on it. a modal will be shown saying,

You can request customization as required!
Note: Extra charges may applicable if customization exceed scope ( you can change the wording to be more normal user centric )
then if its text then we'll give them text-area
if its date then we'll make them choose date only

then we click on save customization and then modal closes and it shows, 'Tick' on the right side indicating the product has been customized and it'll be saved until that page is opened if they refresh the personal customization will bel lost, so when they click on add to cart then those order_item detail including the personalization for that specific item will be stored in database as well

If the personalization is required true then when the user tries to click on add to cart then it'll open the personalization modal automatically and it'll have _Required_ and the text, 'You can request customization as required!' will be replaced with 'Enter personalization' ( feel free to change the wording )

then in the cart also it'll show the personalziation card below the order item so they can see what kind of personalization data they have entered.

and when the place an order happens that personalization will be shown below the each order item's div. ok?

and personalization will be shown everywhere where the order card is being rendered, ie enquiries order page, my orders user page ig?

now the main thing is that having a out of scope customization would require us to ask for more money and then in this case when we are in the pending status

when we can change the quantity the price updates, but now we are going to give a button on the right side of the personalizatio cad request thing and it'll have a rupee icon when we click on it, it'll show a popup asking, 'Extra Personzliation Charge' then ask for us to enter an amount. and when we click on the save then that extra personalization charge would be saved into that order_items table after 'price' named as extra_charges so it'll be easier to track how much extra charges are being applied per item

so update everywhere so that the total_before_fee now calculates with the extra_charges as well

and in the order card when the invoice popup is opened it'll show 'Extra Charges (Personalization)' so the user knows why the extra charges are levied. and it'll be total extra charges across the order_items

and if the manager enters 0 in the extra charge wala modal then this extra charge will never be shown in anywhere ( assuming there was only 1 order item with custom personalization ). ok?

then the user pays for the order and everyone goes happy.

some Q/A

- after the extra charges applies to the order item and when we try to edit the quantity of that order item then only that order item's price will change, the extra charges would still apply into the new price ok? do not remove the extra charges unless the manager go to that modal and writes 0
- this extra charge and stuff will happen at the product status of pending only and after the pending status changes to accepted then client would pay so there is no need of any consent or stuff, they can see the order item small price on the right side as well how much extra is being charges & they can see in the invoice popup as well
- the extra charges would also get considered when calculating and store in the total-after_fee

# Some UI Preference

1. in the public product page the personzliation custom block thing is being shown based on that variant's whether pesonzliation is set for thas well and for this when we are in the edit variant page the personzliation heading would have a toggle on the right side and when we enable it then the more input field will popup so we can use that field to determine which variant has the personalized enabled for them and then when we select that variant on the public product page then only it'll show the 'Peronsalize your shit or something like that' otherwise we wont show it. and the ui part is that it'll have a lucide icon related to personalize on the left side and on the right side it'll show tick when personalize is done
2. when creating a migration read the tidb readme documentation and then based off of that make the alter and create update types in different migration, u can use this migration 20261221121138676 as the starting then increment the last digit accordingly to make others if needed
3. in the order card where the price is written for each order item, so below that it'll write +₹XX.XX below it in green to indicate extra is being charged
4. the extra charges is only shown in the invoice popup modal only if the extra charges cumilative of every order item's extra charges field is above 0 otherwise we wont show this field in the modal
5. when the cancellation request happens then the extra charges would be included in the refund because 'total_before_fee' includes the extra_charges from the order_items too.
