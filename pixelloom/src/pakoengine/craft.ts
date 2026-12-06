/**
 * Per-episode writing notes: the episode's dramatic question, three hook lines to test (the first
 * two seconds), one concrete detail the shots should linger on, and the pinned-comment prompt.
 * Hooks are short enough to read in two seconds. CANON episodes (1.7, 3.1, 3.4) use canon facts only.
 */

export interface Craft {
  question: string;
  hooks: readonly [string, string, string];
  detail: string;
  pinned: string;
  /** cold: open on the decisive moment, then rewind to how it happened. */
  opening?: 'cold' | 'straight';
}

type Row = [question: string, hooks: [string, string, string], detail: string, pinned: string, opening?: 'cold' | 'straight'];

const ROWS: Record<string, Row> = {
  '1.1': ["What's under the tarp?", ["He retired. The tarp didn't.", "Don't look at the corner.", "What's humming under there?"], 'The coffee goes cold while he pretends not to hear it.', 'What do you think is under the tarp?'],
  '1.2': ['Why does the hum get louder every December?', ['It hums back. Half a second late.', 'Year seven. Louder again.', 'Count the red circles.'], 'Seven red circles on a garage calendar.', 'Two tarps, or lift it? Pick one.'],
  '1.3': ['Who was the generator for?', ['His last job. He never handed it in.', 'The lab door had a name on it.', 'His footsteps came back late.'], 'A name plate on a lab door: CHAGY.', 'Who do you think hired him?', 'cold'],
  '1.4': ["How long is PAKO's tab?", ['Longer than the menu.', 'He pays in favours.', 'The sign hums like his garage.'], 'A ledger the size of a door.', "What would you put on PAKO's tab?"],
  '1.5': ['Will he keep the promise?', ["He doesn't do promises.", 'Pinky promise. Christmas Eve.', 'A kid asked if he was a superhero.'], 'A small mitten held out over a fence.', 'Has anyone ever made you promise like that?'],
  '1.6': ["Who said don't?", ['The machine spoke. In his voice.', '11:58 PM. Christmas Eve.', 'One switch. One warning.'], "Pip's window, two houses down, about to light up.", 'Would you have pulled the switch?', 'cold'],
  '1.7': ['What happens at zero?', ['The sky cracked open.', 'Three. Two. One.', 'He was still reaching.'], 'Snow falling around a man who cannot move.', 'Where were you when the sky cracked?', 'cold'],
  '2.1': ['What does a frozen man think about?', ['Day one. Or day nothing.', "He can't move. He can still bill you.", 'Item one, written in frost.'], 'A clock outside the bubble, stopped at midnight.', 'What would be item one on your invoice?'],
  '2.2': ['What is he running from?', ['Someone is running. Half a second ahead.', "It's him. Younger.", 'He never saw how it ended.'], 'Footsteps on ice, out of step with nothing.', 'What would you tell your younger self?', 'cold'],
  '2.3': ['Who is laughing?', ['Something in the ice is laughing.', 'A crumb, frozen in the air.', "He's frowning. You can't tell."], 'One crumb hanging still in the frost.', 'Is the squirrel on his side?'],
  '2.4': ['Whose plate is it?', ['A plate by a dark window.', 'One cookie. One carrot. Nobody came.', 'He should know whose that is.'], 'A carrot left out for someone who never came.', 'Whose plate do you think it is?'],
  '2.5': ['Who is the client?', ["The job isn't done.", 'A radio inside the ice.', 'He finally asked the question.'], 'Static where a name should be.', "Who's the client? Wrong answers only."],
  '2.6': ['Who is on the other side of the crack?', ['The ice just cracked.', 'He said please.', 'Someone came for him.'], 'Warm light behind a hairline crack.', 'Who do you think came?', 'cold'],
  '3.1': ['Who thaws him, and what does he say first?', ["He's still reaching.", 'Long enough.', 'Thaw.'], 'Steam rising off a frozen arm.', 'What would your first words be?'],
  '3.2': ['Who owes whom?', ['CHAGY. We need to talk.', 'Item one: One Christmas.', 'The receipt keeps unrolling.'], 'A receipt long enough to reach the floor.', 'Add one line to the invoice.'],
  '3.3': ['Who gets the last box?', ['The thaw snacks are gone.', 'That laugh again.', 'Shield up. For a pizza.'], 'Cheese on the shield.', 'Squirrel: villain or hero?'],
  '3.4': ['Can he hold the front?', ['Front-left.', 'Incoming.', "He's the tank now."], "Everything stops at the shield's edge.", 'Which squad spot would you take?', 'cold'],
  '3.5': ['Did anyone notice he was gone?', ['You missed it.', 'A receipt in crayon.', 'Somebody noticed.'], 'Crayon letters: ONE PROMISE. OWED.', 'Who noticed when you were gone?'],
  '3.6': ['Will he go home?', ['Christmas is that way.', 'RETURN TO SENDER.', 'He could just leave.'], 'A label peeled off a crate.', 'Should he have stayed?'],
  '4.1': ['Who are the things in the crate for?', ['A box labelled HOLDING.', 'Return by Christmas.', "He's not stealing. He's holding."], 'A mitten, a compass, a toy rocket, a doorbell.', "What's one thing you've been holding on to?"],
  '4.2': ['Does anyone on the Row remember him?', ['Nobody here remembers me. Good.', 'The doorbell rang by itself.', 'Someone is half a second behind him.'], 'Fresh paint on a shuttered window.', 'Who rang the bell?', 'cold'],
  '4.3': ['Who paid the tab?', ['Your tab? Paid.', 'Every week. No name.', 'They said not to tell.'], 'Cash in a ledger, every week he was gone.', "Who paid PAKO's tab? Theories below."],
  '4.4': ['Can you negotiate with a squirrel?', ['One mitten short.', 'A treaty, signed by paw.', 'One snack a day. Forever.'], 'A crumb inside a returned mitten.', 'What should the squirrel take next?'],
  '4.5': ['Why is the machine humming again?', ["It's off. It's humming.", 'MARU wants the machine.', "Don't. Again."], 'A switched-off cable, warm to the touch.', 'Past or future: whose voice is it?', 'cold'],
  '4.6': ['Can he pay what he owes?', ['TO: PAKO.', 'Item one: everything I held.', "He didn't sign it."], 'A pen held over a signature line.', 'Should he sign it?'],
  '5.1': ['Will he share the front?', ['His name is in every slot.', 'PAKO ×6.', 'A tiny drawing in the margin.'], 'A whiteboard with one name, six times.', 'Where do you stand on the chart?'],
  '5.2': ["What's he protecting?", ['He shielded the target.', "It's a dummy.", 'Nobody is supposed to get hit.'], 'A spotless straw dummy next to a snow-covered tank.', "Tag the friend who'd take the snowball for you."],
  '5.3': ['What if the front is the wrong place?', ['Not this time. Follow me.', 'Nobody behind him.', 'Front-left is to the left.'], 'Fresh snow exactly where he stood.', 'When did you last let someone else lead?', 'cold'],
  '5.4': ['What happens when someone stands in front of him?', ['I made one too.', 'A cardboard shield.', 'Get behind me, said the kid.'], 'A crayon hexagon on cardboard.', "Who's your cardboard shield?"],
  '5.5': ['Who walks beside him?', ['Footsteps. Beside him.', 'Two sets of prints. One PAKO.', 'In step.'], 'Two lines of prints in the snow.', "Who's walking beside him?", 'cold'],
  '5.6': ['Is one shield enough?', ['Two at the front.', 'Closer.', 'The storm doubled.'], 'A delivery sled half buried in snow.', 'Front-left or front-right?', 'cold'],
  '6.1': ['What followed him home?', ["BIGBANG's last second.", 'It followed him home.', "A number that won't reach zero."], 'A small glowing 1 by the tarp.', 'Name something that followed you home.'],
  '6.2': ['How do you live with a countdown?', ['3 AM. Tick.', 'No more countdowns.', 'He unplugged the microwave.'], 'Every clock in the garage under a tarp.', "What's your 3 AM tick?"],
  '6.3': ['What if it reaches zero?', ['If it hits zero, the blast finishes.', '0.9', 'Not today.'], 'A number flickering in cupped hands.', 'Would you keep it?', 'cold'],
  '6.4': ['What does MARU want?', ["You have something of the countdown's.", 'It hid behind him.', 'MARU can wait.'], 'A radio on a windowsill, warm.', 'What is MARU waiting for?'],
  '6.5': ['Can a countdown count up?', ['Why does it only say one?', 'Count up!', 'For one second it said 2.'], 'Mittened fingers counting to three.', 'Teach ONE a number in the comments.'],
  '6.6': ['Where do you hide a second?', ['On the bill.', 'Item: 1 second. Owed.', 'Unpaid. On purpose.'], 'A glowing 1 sinking into paper.', 'What would you hide on the invoice?'],
  '7.1': ['Who did his glory days leave behind?', ['Thought you froze.', 'Hold this boot.', 'He left someone in the rain.'], "Rain-stained boots on a cobbler's bench.", "Who's your Old Brass?"],
  '7.2': ['How do you apologise for years?', ["I'm here to apologise. Generally.", 'Apologies accepted: 0.', 'Say what you took.'], 'A plate of apology cookies, mostly crumbs.', "What's the hardest thing you've apologised for?"],
  '7.3': ['Who hired him?', ["Kept this. Thought you'd want it.", 'CLIENT: ______', 'Torn off. On purpose.'], 'A clean tear where a name should be.', 'Who tore off the name?', 'cold'],
  '7.4': ['What did glory cost?', ['New invoice. Different direction.', 'WHAT GLORY COST', 'He kept writing.'], 'Two invoices pinned face to face.', "What's on your what-it-cost list?"],
  '7.5': ["What's behind the Dispatcher's window?", ['STOP ASKING.', 'He wrote back: NO.', 'A knock from the inside.'], 'A gloved hand, two fingers wide.', 'What would you have written back?', 'cold'],
  '7.6': ['Can you pay a debt forward?', ['Anyone from the Row. On my tab.', 'PAID FORWARD.', 'Next week was already paid.'], 'An exact-change jar emptied on a counter.', 'Who are you paying forward?'],
  '8.1': ['What is the thread?', ['A thread hanging in the air.', 'Every clock ticked once.', "He didn't pull it."], 'A glowing thread over the frozen blast.', 'Pull it, or leave it?', 'cold'],
  '8.2': ['What is MARU waiting for?', ['You came.', "We'll wait together.", 'MARU said nothing.'], 'Two figures in the snow, a few steps apart.', 'What would you wait this long for?'],
  '8.3': ["What's inside the Knot?", ['Every December at once.', 'Snow falling up.', 'He found himself, still reaching.'], 'Christmas lights blinking backwards.', 'Which December would you go back to?', 'cold'],
  '8.4': ['Which voice is his?', ["Don't. Do. Wait.", 'All of them are him.', 'They agree on one thing.'], 'His own voice from every direction.', 'Past or future? Pick one.'],
  '8.5': ['Can he stop time for someone else?', ['Not you.', 'Stasis against stasis.', 'CHAGY started to freeze.'], "Fingers moving again at the shield's edge.", 'Who would you hold the line for?', 'cold'],
  '8.6': ['Can the Knot loosen without breaking?', ['One thread a year.', 'All at once is how I got here.', "That's what the hum is."], 'The garage, humming gently.', 'Deal or no deal?'],
  '9.1': ['Can he have one normal Christmas?', ['12 days to Christmas Eve.', 'We count up in this house.', 'NO SWITCHES.'], 'A calendar turned to face the wall.', "What's on your 12-day list?"],
  '9.2': ['Who will come?', ['TO: WHOEVER PAID MY TAB', 'Invitations. My garage.', 'The envelope was gone.'], 'An envelope addressed to a squirrel.', 'Who would you invite?'],
  '9.3': ['Who is asking if he is coming?', ['The tarp moved.', 'Is he coming?', 'Not like that.'], 'Three tarps over one machine.', 'Whose voice was that?', 'cold'],
  '9.4': ['Will the squirrel behave?', ['Half the snacks are gone.', 'A gift-wrapped acorn.', 'Guest list: +1.'], 'An acorn on the shelf beside the mitten.', 'Give the squirrel a guest-list name.'],
  '9.5': ['Will he reach?', ['11:58 PM. Again.', 'The tarps slid off by themselves.', 'Everyone looked at him.'], 'A hand rising toward a switch.', 'Will he reach? Yes or no.', 'cold'],
  '9.6': ['What does he do instead?', ['Now I know.', 'He lowered his hand.', 'Midnight. Nothing happened.'], 'A small hand taking his.', 'What would you have done?'],
  '10.1': ['Who saved him a seat?', ['SAVED YOU A SEAT.', 'Same handwriting.', 'Not holding. Keeping.'], 'One slice in a box with no name.', 'Who saved the seat?'],
  '10.2': ['Is there room for everyone?', ['Every seat taken.', '...Is there room?', 'A radio in a chair.'], 'A tiny chair for a squirrel.', 'Who gets the last chair at your table?'],
  '10.3': ['What does ONE count now?', ["It's not a countdown anymore.", "Days everyone's been okay: 4", 'Keep counting.'], 'A glowing 4 on a high shelf.', 'How many days for you?'],
  '10.4': ['Whose plate is it?', ['Tonight, the window is lit.', 'One bite out of the cookie.', "He didn't knock."], 'A pizza crust next to a cookie.', 'Whose plate? Final answer.', 'cold'],
  '10.5': ['What is the invoice for?', ['Item one. Paid.', "You can't pay item one.", 'So I remember who I owe.'], 'A bag of coins pushed back across a bench.', 'What should never be paid off?'],
  '10.6': ["What's under the new tarp?", ['The tarp moves.', 'Not the end.', 'Retired. Finally.'], 'Light spilling from under a lifted corner.', "What's under the new tarp?", 'cold'],
};

export const CRAFT: Readonly<Record<string, Craft>> = Object.fromEntries(
  Object.entries(ROWS).map(([id, [question, hooks, detail, pinned, opening]]) => [id, { question, hooks, detail, pinned, opening: opening ?? 'straight' }]),
);

export const craftOf = (epId: string): Craft | undefined => CRAFT[epId];
