import { CulturalItem, Difficulty, EasyRoundOptions } from '../types';
import { createSeededRng, seededShuffle } from './multiplayer';
import { hasNonEnglishTitleMarkers } from './languageFilters';

export function usesTitleChoices(difficulty: Difficulty): boolean {
  return difficulty === 'easy' || difficulty === 'normal';
}

// Large diverse distractor pool to prevent recycled options in Easy Mode
export const MUSIC_DISTRACTORS = [
  // 2020s & 2010s
  { title: 'Sour', creator: 'Olivia Rodrigo' },
  { title: 'Guts', creator: 'Olivia Rodrigo' },
  { title: 'When We All Fall Asleep, Where Do We Go?', creator: 'Billie Eilish' },
  { title: 'Happier Than Ever', creator: 'Billie Eilish' },
  { title: 'Future Nostalgia', creator: 'Dua Lipa' },
  { title: 'After Hours', creator: 'The Weeknd' },
  { title: 'Dawn FM', creator: 'The Weeknd' },
  { title: 'SOS', creator: 'SZA' },
  { title: 'Midnights', creator: 'Taylor Swift' },
  { title: 'Folklore', creator: 'Taylor Swift' },
  { title: '1989', creator: 'Taylor Swift' },
  { title: 'Renaissance', creator: 'Beyoncé' },
  { title: 'Lemonade', creator: 'Beyoncé' },
  { title: 'Un Verano Sin Ti', creator: 'Bad Bunny' },
  { title: 'Harry’s House', creator: 'Harry Styles' },
  { title: 'Fine Line', creator: 'Harry Styles' },
  { title: 'Melodrama', creator: 'Lorde' },
  { title: 'Pure Heroine', creator: 'Lorde' },
  { title: 'Currents', creator: 'Tame Impala' },
  { title: 'Random Access Memories', creator: 'Daft Punk' },
  { title: 'Blonde', creator: 'Frank Ocean' },
  { title: 'Channel Orange', creator: 'Frank Ocean' },
  { title: 'To Pimp a Butterfly', creator: 'Kendrick Lamar' },
  { title: 'DAMN.', creator: 'Kendrick Lamar' },
  { title: 'good kid, m.A.A.d city', creator: 'Kendrick Lamar' },
  { title: '21', creator: 'Adele' },
  { title: '25', creator: 'Adele' },
  { title: '30', creator: 'Adele' },
  { title: 'My Beautiful Dark Twisted Fantasy', creator: 'Kanye West' },
  { title: 'Graduation', creator: 'Kanye West' },
  { title: 'Born to Die', creator: 'Lana Del Rey' },
  { title: 'Norman Fucking Rockwell!', creator: 'Lana Del Rey' },
  { title: 'AM', creator: 'Arctic Monkeys' },
  { title: 'The Fame', creator: 'Lady Gaga' },
  { title: 'IGOR', creator: 'Tyler, the Creator' },
  { title: 'Golden Hour', creator: 'Kacey Musgraves' },
  { title: 'Punisher', creator: 'Phoebe Bridgers' },
  // 1990s & 2000s
  { title: 'Back to Black', creator: 'Amy Winehouse' },
  { title: 'Is This It', creator: 'The Strokes' },
  { title: 'Room on Fire', creator: 'The Strokes' },
  { title: 'Demon Days', creator: 'Gorillaz' },
  { title: 'Gorillaz', creator: 'Gorillaz' },
  { title: 'Elephant', creator: 'The White Stripes' },
  { title: 'White Blood Cells', creator: 'The White Stripes' },
  { title: 'Discovery', creator: 'Daft Punk' },
  { title: 'Homework', creator: 'Daft Punk' },
  { title: 'OK Computer', creator: 'Radiohead' },
  { title: 'Kid A', creator: 'Radiohead' },
  { title: 'The Bends', creator: 'Radiohead' },
  { title: 'Nevermind', creator: 'Nirvana' },
  { title: 'In Utero', creator: 'Nirvana' },
  { title: 'The Miseducation of Lauryn Hill', creator: 'Lauryn Hill' },
  { title: '(What’s the Story) Morning Glory?', creator: 'Oasis' },
  { title: 'Definitely Maybe', creator: 'Oasis' },
  { title: 'Homogenic', creator: 'Björk' },
  { title: 'Post', creator: 'Björk' },
  { title: 'Dookie', creator: 'Green Day' },
  { title: 'American Idiot', creator: 'Green Day' },
  { title: 'Automatic for the People', creator: 'R.E.M.' },
  { title: 'The Low End Theory', creator: 'A Tribe Called Quest' },
  { title: 'The Marshall Mathers LP', creator: 'Eminem' },
  { title: 'A Rush of Blood to the Head', creator: 'Coldplay' },
  { title: 'Parachutes', creator: 'Coldplay' },
  { title: 'Grace', creator: 'Jeff Buckley' },
  { title: 'Californication', creator: 'Red Hot Chili Peppers' },
  { title: 'The Slim Shady LP', creator: 'Eminem' },
  // 1970s & 1980s
  { title: 'Thriller', creator: 'Michael Jackson' },
  { title: 'Bad', creator: 'Michael Jackson' },
  { title: 'Off the Wall', creator: 'Michael Jackson' },
  { title: 'Purple Rain', creator: 'Prince' },
  { title: 'Sign o’ the Times', creator: 'Prince' },
  { title: 'Back in Black', creator: 'AC/DC' },
  { title: 'Highway to Hell', creator: 'AC/DC' },
  { title: 'Master of Puppets', creator: 'Metallica' },
  { title: 'Ride the Lightning', creator: 'Metallica' },
  { title: 'The Joshua Tree', creator: 'U2' },
  { title: 'War', creator: 'U2' },
  { title: 'The Dark Side of the Moon', creator: 'Pink Floyd' },
  { title: 'Wish You Were Here', creator: 'Pink Floyd' },
  { title: 'The Wall', creator: 'Pink Floyd' },
  { title: 'Rumours', creator: 'Fleetwood Mac' },
  { title: 'Fleetwood Mac', creator: 'Fleetwood Mac' },
  { title: 'A Night at the Opera', creator: 'Queen' },
  { title: 'News of the World', creator: 'Queen' },
  { title: 'Songs in the Key of Life', creator: 'Stevie Wonder' },
  { title: 'Innervisions', creator: 'Stevie Wonder' },
  { title: 'Led Zeppelin IV', creator: 'Led Zeppelin' },
  { title: 'Physical Graffiti', creator: 'Led Zeppelin' },
  { title: 'London Calling', creator: 'The Clash' },
  { title: 'Unknown Pleasures', creator: 'Joy Division' },
  { title: 'Closer', creator: 'Joy Division' },
  { title: 'Remain in Light', creator: 'Talking Heads' },
  { title: 'Exile on Main St.', creator: 'The Rolling Stones' },
  { title: 'Sticky Fingers', creator: 'The Rolling Stones' },
  { title: 'The Rise and Fall of Ziggy Stardust', creator: 'David Bowie' },
  { title: 'Heroes', creator: 'David Bowie' },
  { title: 'Hunky Dory', creator: 'David Bowie' },
  { title: 'Blue', creator: 'Joni Mitchell' },
  { title: 'Court and Spark', creator: 'Joni Mitchell' },
  { title: 'Horses', creator: 'Patti Smith' },
  { title: 'Exodus', creator: 'Bob Marley' },
  { title: 'Legend', creator: 'Bob Marley' },
  { title: 'Like a Prayer', creator: 'Madonna' },
  { title: 'Appetite for Destruction', creator: 'Guns N’ Roses' },
  { title: 'The Queen Is Dead', creator: 'The Smiths' },
  { title: 'Disintegration', creator: 'The Cure' },
  { title: 'Hounds of Love', creator: 'Kate Bush' },
  { title: 'Paranoid', creator: 'Black Sabbath' },
  { title: 'Tapestry', creator: 'Carole King' },
  { title: 'What’s Going On', creator: 'Marvin Gaye' },
  // 1950s & 1960s
  { title: 'Abbey Road', creator: 'The Beatles' },
  { title: 'Sgt. Pepper’s Lonely Hearts Club Band', creator: 'The Beatles' },
  { title: 'Revolver', creator: 'The Beatles' },
  { title: 'Rubber Soul', creator: 'The Beatles' },
  { title: 'Pet Sounds', creator: 'The Beach Boys' },
  { title: 'Highway 61 Revisited', creator: 'Bob Dylan' },
  { title: 'Blonde on Blonde', creator: 'Bob Dylan' },
  { title: 'Kind of Blue', creator: 'Miles Davis' },
  { title: 'At Folsom Prison', creator: 'Johnny Cash' },
  { title: 'Are You Experienced', creator: 'The Jimi Hendrix Experience' },
  { title: 'Axis: Bold as Love', creator: 'The Jimi Hendrix Experience' },
  { title: 'The Velvet Underground & Nico', creator: 'The Velvet Underground' },
  { title: 'White Light/White Heat', creator: 'The Velvet Underground' },
  { title: 'After School Session', creator: 'Chuck Berry' },
  { title: 'Elvis Presley', creator: 'Elvis Presley' },
  { title: 'I Never Loved a Man the Way I Love You', creator: 'Aretha Franklin' },
  { title: 'Lady Soul', creator: 'Aretha Franklin' },
  { title: 'Bridge over Troubled Water', creator: 'Simon & Garfunkel' },
  { title: 'The Doors', creator: 'The Doors' },
];

export const BOOKS_DISTRACTORS = [
  // Contemporary & 21st Century
  { title: 'The Road', creator: 'Cormac McCarthy' },
  { title: 'No Country for Old Men', creator: 'Cormac McCarthy' },
  { title: 'Blood Meridian', creator: 'Cormac McCarthy' },
  { title: 'The Hunger Games', creator: 'Suzanne Collins' },
  { title: 'Catching Fire', creator: 'Suzanne Collins' },
  { title: 'Normal People', creator: 'Sally Rooney' },
  { title: 'Conversations with Friends', creator: 'Sally Rooney' },
  { title: 'The Da Vinci Code', creator: 'Dan Brown' },
  { title: 'Angels & Demons', creator: 'Dan Brown' },
  { title: 'Harry Potter and the Philosopher’s Stone', creator: 'J. K. Rowling' },
  { title: 'Harry Potter and the Prisoner of Azkaban', creator: 'J. K. Rowling' },
  { title: 'Norwegian Wood', creator: 'Haruki Murakami' },
  { title: 'Kafka on the Shore', creator: 'Haruki Murakami' },
  { title: 'The Kite Runner', creator: 'Khaled Hosseini' },
  { title: 'A Thousand Splendid Suns', creator: 'Khaled Hosseini' },
  { title: 'Never Let Me Go', creator: 'Kazuo Ishiguro' },
  { title: 'The Remains of the Day', creator: 'Kazuo Ishiguro' },
  { title: 'Atonement', creator: 'Ian McEwan' },
  { title: 'Life of Pi', creator: 'Yann Martel' },
  { title: 'The Shining', creator: 'Stephen King' },
  { title: 'It', creator: 'Stephen King' },
  { title: 'Misery', creator: 'Stephen King' },
  { title: 'The Stand', creator: 'Stephen King' },
  { title: 'The Hitchhiker’s Guide to the Galaxy', creator: 'Douglas Adams' },
  { title: 'The Handmaid’s Tale', creator: 'Margaret Atwood' },
  { title: 'Oryx and Crake', creator: 'Margaret Atwood' },
  { title: 'Neuromancer', creator: 'William Gibson' },
  { title: 'Gone Girl', creator: 'Gillian Flynn' },
  { title: 'Where the Crawdads Sing', creator: 'Delia Owens' },
  { title: 'The Alchemist', creator: 'Paulo Coelho' },
  { title: 'Blindness', creator: 'José Saramago' },
  { title: 'A Game of Thrones', creator: 'George R. R. Martin' },
  { title: 'A Clash of Kings', creator: 'George R. R. Martin' },
  { title: 'The Fault in Our Stars', creator: 'John Green' },
  { title: 'Midnight’s Children', creator: 'Salman Rushdie' },
  { title: 'The Color Purple', creator: 'Alice Walker' },
  { title: 'The God of Small Things', creator: 'Arundhati Roy' },
  { title: 'White Teeth', creator: 'Zadie Smith' },
  { title: 'Infinite Jest', creator: 'David Foster Wallace' },
  // 20th Century Classics
  { title: 'One Hundred Years of Solitude', creator: 'Gabriel García Márquez' },
  { title: 'Love in the Time of Cholera', creator: 'Gabriel García Márquez' },
  { title: 'To Kill a Mockingbird', creator: 'Harper Lee' },
  { title: 'Nineteen Eighty-Four', creator: 'George Orwell' },
  { title: 'Animal Farm', creator: 'George Orwell' },
  { title: 'The Great Gatsby', creator: 'F. Scott Fitzgerald' },
  { title: 'Tender Is the Night', creator: 'F. Scott Fitzgerald' },
  { title: 'The Catcher in the Rye', creator: 'J. D. Salinger' },
  { title: 'Franny and Zooey', creator: 'J. D. Salinger' },
  { title: 'Brave New World', creator: 'Aldous Huxley' },
  { title: 'The Hobbit', creator: 'J. R. R. Tolkien' },
  { title: 'The Lord of the Rings', creator: 'J. R. R. Tolkien' },
  { title: 'The Silmarillion', creator: 'J. R. R. Tolkien' },
  { title: 'Fahrenheit 451', creator: 'Ray Bradbury' },
  { title: 'The Martian Chronicles', creator: 'Ray Bradbury' },
  { title: 'Lord of the Flies', creator: 'William Golding' },
  { title: 'The Stranger', creator: 'Albert Camus' },
  { title: 'The Plague', creator: 'Albert Camus' },
  { title: 'The Metamorphosis', creator: 'Franz Kafka' },
  { title: 'The Trial', creator: 'Franz Kafka' },
  { title: 'The Castle', creator: 'Franz Kafka' },
  { title: 'The Old Man and the Sea', creator: 'Ernest Hemingway' },
  { title: 'For Whom the Bell Tolls', creator: 'Ernest Hemingway' },
  { title: 'A Farewell to Arms', creator: 'Ernest Hemingway' },
  { title: 'The Sun Also Rises', creator: 'Ernest Hemingway' },
  { title: 'Beloved', creator: 'Toni Morrison' },
  { title: 'Song of Solomon', creator: 'Toni Morrison' },
  { title: 'Slaughterhouse-Five', creator: 'Kurt Vonnegut' },
  { title: 'Cat’s Cradle', creator: 'Kurt Vonnegut' },
  { title: 'Things Fall Apart', creator: 'Chinua Achebe' },
  { title: 'Invisible Man', creator: 'Ralph Ellison' },
  { title: 'Ulysses', creator: 'James Joyce' },
  { title: 'Dubliners', creator: 'James Joyce' },
  { title: 'A Portrait of the Artist as a Young Man', creator: 'James Joyce' },
  { title: 'Mrs Dalloway', creator: 'Virginia Woolf' },
  { title: 'To the Lighthouse', creator: 'Virginia Woolf' },
  { title: 'Orlando', creator: 'Virginia Woolf' },
  { title: 'The Sound and the Fury', creator: 'William Faulkner' },
  { title: 'As I Lay Dying', creator: 'William Faulkner' },
  { title: 'The Grapes of Wrath', creator: 'John Steinbeck' },
  { title: 'East of Eden', creator: 'John Steinbeck' },
  { title: 'Of Mice and Men', creator: 'John Steinbeck' },
  { title: 'On the Road', creator: 'Jack Kerouac' },
  { title: 'Dune', creator: 'Frank Herbert' },
  { title: 'The Little Prince', creator: 'Antoine de Saint-Exupéry' },
  // 19th Century & Ancient Epics
  { title: 'Frankenstein', creator: 'Mary Shelley' },
  { title: 'Pride and Prejudice', creator: 'Jane Austen' },
  { title: 'Sense and Sensibility', creator: 'Jane Austen' },
  { title: 'Emma', creator: 'Jane Austen' },
  { title: 'Persuasion', creator: 'Jane Austen' },
  { title: 'Moby-Dick', creator: 'Herman Melville' },
  { title: 'Jane Eyre', creator: 'Charlotte Brontë' },
  { title: 'Wuthering Heights', creator: 'Emily Brontë' },
  { title: 'A Tale of Two Cities', creator: 'Charles Dickens' },
  { title: 'Great Expectations', creator: 'Charles Dickens' },
  { title: 'Oliver Twist', creator: 'Charles Dickens' },
  { title: 'David Copperfield', creator: 'Charles Dickens' },
  { title: 'Crime and Punishment', creator: 'Fyodor Dostoevsky' },
  { title: 'The Brothers Karamazov', creator: 'Fyodor Dostoevsky' },
  { title: 'The Idiot', creator: 'Fyodor Dostoevsky' },
  { title: 'War and Peace', creator: 'Leo Tolstoy' },
  { title: 'Anna Karenina', creator: 'Leo Tolstoy' },
  { title: 'Dracula', creator: 'Bram Stoker' },
  { title: 'The Picture of Dorian Gray', creator: 'Oscar Wilde' },
  { title: 'Les Misérables', creator: 'Victor Hugo' },
  { title: 'The Hunchback of Notre-Dame', creator: 'Victor Hugo' },
  { title: 'Madame Bovary', creator: 'Gustave Flaubert' },
  { title: 'The Count of Monte Cristo', creator: 'Alexandre Dumas' },
  { title: 'The Three Musketeers', creator: 'Alexandre Dumas' },
  { title: 'Don Quixote', creator: 'Miguel de Cervantes' },
  { title: 'The Divine Comedy', creator: 'Dante Alighieri' },
  { title: 'The Odyssey', creator: 'Homer' },
  { title: 'The Iliad', creator: 'Homer' },
  { title: 'The Art of War', creator: 'Sun Tzu' },
  { title: 'Bible', creator: 'Various authors' },
  { title: 'Tao Te Ching', creator: 'Laozi' },
  { title: 'Republic', creator: 'Plato' },
  { title: 'Meditations', creator: 'Marcus Aurelius' },
  { title: 'Beowulf', creator: 'Anonymous' },
  { title: 'The Prince', creator: 'Niccolò Machiavelli' },
  { title: 'Hamlet', creator: 'William Shakespeare' },
  { title: 'Macbeth', creator: 'William Shakespeare' },
];

export const ART_DISTRACTORS = [
  // Modern & Contemporary
  { title: 'Campbell’s Soup Cans', creator: 'Andy Warhol' },
  { title: 'Marilyn Diptych', creator: 'Andy Warhol' },
  { title: 'The Two Fridas', creator: 'Frida Kahlo' },
  { title: 'The Broken Column', creator: 'Frida Kahlo' },
  { title: 'Self-Portrait with Thorn Necklace', creator: 'Frida Kahlo' },
  { title: 'The Son of Man', creator: 'René Magritte' },
  { title: 'The Treachery of Images', creator: 'René Magritte' },
  { title: 'Nighthawks', creator: 'Edward Hopper' },
  { title: 'Automat', creator: 'Edward Hopper' },
  { title: 'Guernica', creator: 'Pablo Picasso' },
  { title: 'Les Demoiselles d’Avignon', creator: 'Pablo Picasso' },
  { title: 'The Weeping Woman', creator: 'Pablo Picasso' },
  { title: 'The Old Guitarist', creator: 'Pablo Picasso' },
  { title: 'American Gothic', creator: 'Grant Wood' },
  { title: 'The Persistence of Memory', creator: 'Salvador Dalí' },
  { title: 'Swans Reflecting Elephants', creator: 'Salvador Dalí' },
  { title: 'Girl with Balloon', creator: 'Banksy' },
  { title: 'Love is in the Bin', creator: 'Banksy' },
  { title: 'Untitled (Skull)', creator: 'Jean-Michel Basquiat' },
  { title: 'Untitled (Boxer)', creator: 'Jean-Michel Basquiat' },
  { title: 'Radiant Baby', creator: 'Keith Haring' },
  { title: 'Crack is Wack', creator: 'Keith Haring' },
  { title: 'Infinity Mirrored Room', creator: 'Yayoi Kusama' },
  { title: 'A Bigger Splash', creator: 'David Hockney' },
  { title: 'Portrait of an Artist (Pool with Two Figures)', creator: 'David Hockney' },
  { title: 'No. 5, 1948', creator: 'Jackson Pollock' },
  { title: 'Autumn Rhythm (Number 30)', creator: 'Jackson Pollock' },
  { title: 'Orange, Red, Yellow', creator: 'Mark Rothko' },
  { title: 'No. 61 (Rust and Blue)', creator: 'Mark Rothko' },
  { title: 'Whaam!', creator: 'Roy Lichtenstein' },
  { title: 'Drowning Girl', creator: 'Roy Lichtenstein' },
  // Impressionism & Expressionism
  { title: 'The Starry Night', creator: 'Vincent van Gogh' },
  { title: 'Sunflowers', creator: 'Vincent van Gogh' },
  { title: 'Cafe Terrace at Night', creator: 'Vincent van Gogh' },
  { title: 'Bedroom in Arles', creator: 'Vincent van Gogh' },
  { title: 'Wheatfield with Crows', creator: 'Vincent van Gogh' },
  { title: 'The Scream', creator: 'Edvard Munch' },
  { title: 'Madonna', creator: 'Edvard Munch' },
  { title: 'The Kiss', creator: 'Gustav Klimt' },
  { title: 'Portrait of Adele Bloch-Bauer I', creator: 'Gustav Klimt' },
  { title: 'Water Lilies', creator: 'Claude Monet' },
  { title: 'Impression, Sunrise', creator: 'Claude Monet' },
  { title: 'Woman with a Parasol', creator: 'Claude Monet' },
  { title: 'A Sunday on La Grande Jatte', creator: 'Georges Seurat' },
  { title: 'A Bar at the Folies-Bergère', creator: 'Édouard Manet' },
  { title: 'Le Déjeuner sur l’herbe', creator: 'Édouard Manet' },
  { title: 'The Great Wave off Kanagawa', creator: 'Hokusai' },
  { title: 'Fine Wind, Clear Morning', creator: 'Hokusai' },
  { title: 'Wanderer above the Sea of Fog', creator: 'Caspar David Friedrich' },
  { title: 'The Abbey in the Oakwood', creator: 'Caspar David Friedrich' },
  { title: 'Liberty Leading the People', creator: 'Eugène Delacroix' },
  { title: 'The Raft of the Medusa', creator: 'Théodore Géricault' },
  { title: 'The Third of May 1808', creator: 'Francisco Goya' },
  { title: 'Saturn Devouring His Son', creator: 'Francisco Goya' },
  { title: 'The Gleaners', creator: 'Jean-François Millet' },
  { title: 'Bal du moulin de la Galette', creator: 'Pierre-Auguste Renoir' },
  { title: 'Luncheon of the Boating Party', creator: 'Pierre-Auguste Renoir' },
  { title: 'The Dance Class', creator: 'Edgar Degas' },
  { title: 'The Card Players', creator: 'Paul Cézanne' },
  { title: 'Mont Sainte-Victoire', creator: 'Paul Cézanne' },
  // Renaissance & Baroque
  { title: 'Mona Lisa', creator: 'Leonardo da Vinci' },
  { title: 'The Last Supper', creator: 'Leonardo da Vinci' },
  { title: 'Lady with an Ermine', creator: 'Leonardo da Vinci' },
  { title: 'The Creation of Adam', creator: 'Michelangelo' },
  { title: 'The Last Judgment', creator: 'Michelangelo' },
  { title: 'The Birth of Venus', creator: 'Sandro Botticelli' },
  { title: 'Primavera', creator: 'Sandro Botticelli' },
  { title: 'Girl with a Pearl Earring', creator: 'Johannes Vermeer' },
  { title: 'The Milkmaid', creator: 'Johannes Vermeer' },
  { title: 'The Art of Painting', creator: 'Johannes Vermeer' },
  { title: 'The Night Watch', creator: 'Rembrandt' },
  { title: 'Self-Portrait with Two Circles', creator: 'Rembrandt' },
  { title: 'Las Meninas', creator: 'Diego Velázquez' },
  { title: 'The School of Athens', creator: 'Raphael' },
  { title: 'The Sistine Madonna', creator: 'Raphael' },
  { title: 'The Tower of Babel', creator: 'Pieter Bruegel' },
  { title: 'Hunters in the Snow', creator: 'Pieter Bruegel' },
  { title: 'The Arnolfini Portrait', creator: 'Jan van Eyck' },
  { title: 'Ghent Altarpiece', creator: 'Jan van Eyck' },
  { title: 'The Garden of Earthly Delights', creator: 'Hieronymus Bosch' },
  { title: 'The Calling of Saint Matthew', creator: 'Caravaggio' },
  { title: 'Judith Beheading Holofernes', creator: 'Caravaggio' },
];

export const MOVIES_DISTRACTORS = [
  // 2010s & 2020s
  { title: 'Oppenheimer', creator: 'Christopher Nolan' },
  { title: 'Dunkirk', creator: 'Christopher Nolan' },
  { title: 'Interstellar', creator: 'Christopher Nolan' },
  { title: 'Inception', creator: 'Christopher Nolan' },
  { title: 'Barbie', creator: 'Greta Gerwig' },
  { title: 'Little Women', creator: 'Greta Gerwig' },
  { title: 'Lady Bird', creator: 'Greta Gerwig' },
  { title: 'Dune', creator: 'Denis Villeneuve' },
  { title: 'Arrival', creator: 'Denis Villeneuve' },
  { title: 'Blade Runner 2049', creator: 'Denis Villeneuve' },
  { title: 'Everything Everywhere All at Once', creator: 'Daniel Kwan and Daniel Scheinert' },
  { title: 'Get Out', creator: 'Jordan Peele' },
  { title: 'Us', creator: 'Jordan Peele' },
  { title: 'Nope', creator: 'Jordan Peele' },
  { title: 'La La Land', creator: 'Damien Chazelle' },
  { title: 'Whiplash', creator: 'Damien Chazelle' },
  { title: 'Moonlight', creator: 'Barry Jenkins' },
  { title: 'The Grand Budapest Hotel', creator: 'Wes Anderson' },
  { title: 'Mad Max: Fury Road', creator: 'George Miller' },
  { title: 'The Social Network', creator: 'David Fincher' },
  { title: 'Gone Girl', creator: 'David Fincher' },
  { title: 'The Wolf of Wall Street', creator: 'Martin Scorsese' },
  { title: 'Knives Out', creator: 'Rian Johnson' },
  { title: 'Once Upon a Time in Hollywood', creator: 'Quentin Tarantino' },
  { title: 'Django Unchained', creator: 'Quentin Tarantino' },
  { title: 'Her', creator: 'Spike Jonze' },
  { title: 'Gravity', creator: 'Alfonso Cuarón' },
  { title: '12 Years a Slave', creator: 'Steve McQueen' },
  { title: 'Spotlight', creator: 'Tom McCarthy' },
  { title: 'The Shape of Water', creator: 'Guillermo del Toro' },
  { title: 'Jojo Rabbit', creator: 'Taika Waititi' },
  { title: 'Black Swan', creator: 'Darren Aronofsky' },
  { title: 'Birdman', creator: 'Alejandro G. Iñárritu' },
  { title: 'The Revenant', creator: 'Alejandro G. Iñárritu' },
  { title: 'The Avengers', creator: 'Joss Whedon' },
  { title: 'Black Panther', creator: 'Ryan Coogler' },
  { title: 'Spider-Man: Into the Spider-Verse', creator: 'Bob Persichetti' },
  { title: 'Inside Out', creator: 'Pete Docter' },
  { title: 'Toy Story 3', creator: 'Lee Unkrich' },
  { title: 'WALL-E', creator: 'Andrew Stanton' },
  // 1990s & 2000s
  { title: 'No Country for Old Men', creator: 'Coen brothers' },
  { title: 'There Will Be Blood', creator: 'Paul Thomas Anderson' },
  { title: 'The Dark Knight', creator: 'Christopher Nolan' },
  { title: 'Memento', creator: 'Christopher Nolan' },
  { title: 'The Departed', creator: 'Martin Scorsese' },
  { title: 'Gladiator', creator: 'Ridley Scott' },
  { title: 'The Lord of the Rings: The Fellowship of the Ring', creator: 'Peter Jackson' },
  { title: 'The Lord of the Rings: The Return of the King', creator: 'Peter Jackson' },
  { title: 'Eternal Sunshine of the Spotless Mind', creator: 'Michel Gondry' },
  { title: 'Lost in Translation', creator: 'Sofia Coppola' },
  { title: 'Children of Men', creator: 'Alfonso Cuarón' },
  { title: 'Zodiac', creator: 'David Fincher' },
  { title: 'Fight Club', creator: 'David Fincher' },
  { title: 'Se7en', creator: 'David Fincher' },
  { title: 'Inglourious Basterds', creator: 'Quentin Tarantino' },
  { title: 'Kill Bill: Volume 1', creator: 'Quentin Tarantino' },
  { title: 'Pulp Fiction', creator: 'Quentin Tarantino' },
  { title: 'Reservoir Dogs', creator: 'Quentin Tarantino' },
  { title: 'The Matrix', creator: 'The Wachowskis' },
  { title: 'The Truman Show', creator: 'Peter Weir' },
  { title: 'The Shawshank Redemption', creator: 'Frank Darabont' },
  { title: 'Forrest Gump', creator: 'Robert Zemeckis' },
  { title: 'Goodfellas', creator: 'Martin Scorsese' },
  { title: 'Fargo', creator: 'Coen brothers' },
  { title: 'The Big Lebowski', creator: 'Coen brothers' },
  { title: 'The Silence of the Lambs', creator: 'Jonathan Demme' },
  { title: 'Jurassic Park', creator: 'Steven Spielberg' },
  { title: "Schindler's List", creator: 'Steven Spielberg' },
  { title: 'Saving Private Ryan', creator: 'Steven Spielberg' },
  { title: 'Titanic', creator: 'James Cameron' },
  { title: 'Avatar', creator: 'James Cameron' },
  { title: 'Toy Story', creator: 'John Lasseter' },
  { title: 'Finding Nemo', creator: 'Andrew Stanton' },
  { title: 'Good Will Hunting', creator: 'Gus Van Sant' },
  { title: 'American Beauty', creator: 'Sam Mendes' },
  { title: 'The Sixth Sense', creator: 'M. Night Shyamalan' },
  { title: 'Heat', creator: 'Michael Mann' },
  // 1930s–1980s
  { title: 'The Godfather', creator: 'Francis Ford Coppola' },
  { title: 'The Godfather Part II', creator: 'Francis Ford Coppola' },
  { title: 'Apocalypse Now', creator: 'Francis Ford Coppola' },
  { title: 'Star Wars', creator: 'George Lucas' },
  { title: 'The Empire Strikes Back', creator: 'Irvin Kershner' },
  { title: 'Raiders of the Lost Ark', creator: 'Steven Spielberg' },
  { title: 'Jaws', creator: 'Steven Spielberg' },
  { title: 'E.T. the Extra-Terrestrial', creator: 'Steven Spielberg' },
  { title: 'Back to the Future', creator: 'Robert Zemeckis' },
  { title: 'Blade Runner', creator: 'Ridley Scott' },
  { title: 'Alien', creator: 'Ridley Scott' },
  { title: 'Aliens', creator: 'James Cameron' },
  { title: 'The Terminator', creator: 'James Cameron' },
  { title: 'The Shining', creator: 'Stanley Kubrick' },
  { title: 'A Clockwork Orange', creator: 'Stanley Kubrick' },
  { title: '2001: A Space Odyssey', creator: 'Stanley Kubrick' },
  { title: 'Dr. Strangelove', creator: 'Stanley Kubrick' },
  { title: 'Taxi Driver', creator: 'Martin Scorsese' },
  { title: 'Raging Bull', creator: 'Martin Scorsese' },
  { title: 'Chinatown', creator: 'Roman Polanski' },
  { title: "One Flew Over the Cuckoo's Nest", creator: 'Miloš Forman' },
  { title: 'Rocky', creator: 'John G. Avildsen' },
  { title: 'Psycho', creator: 'Alfred Hitchcock' },
  { title: 'Vertigo', creator: 'Alfred Hitchcock' },
  { title: 'Rear Window', creator: 'Alfred Hitchcock' },
  { title: 'North by Northwest', creator: 'Alfred Hitchcock' },
  { title: 'Lawrence of Arabia', creator: 'David Lean' },
  { title: 'Casablanca', creator: 'Michael Curtiz' },
  { title: 'Citizen Kane', creator: 'Orson Welles' },
  { title: 'Sunset Boulevard', creator: 'Billy Wilder' },
  { title: 'Some Like It Hot', creator: 'Billy Wilder' },
  { title: "Singin' in the Rain", creator: 'Gene Kelly and Stanley Donen' },
  { title: 'The Wizard of Oz', creator: 'Victor Fleming' },
  { title: 'Gone with the Wind', creator: 'Victor Fleming' },
  { title: 'The Sound of Music', creator: 'Robert Wise' },
  { title: 'Die Hard', creator: 'John McTiernan' },
  { title: 'Ghostbusters', creator: 'Ivan Reitman' },
  { title: 'The Breakfast Club', creator: 'John Hughes' },
  { title: 'Do the Right Thing', creator: 'Spike Lee' },
];

export interface EasyDistractorSource {
  category?: CulturalItem['category'];
  title: string;
  creator: string;
  id?: string;
  year?: number;
  slug?: string;
  wikiSlug?: string;
  pageId?: number;
  wikiPageId?: number;
  image?: string;
  genreOrMovement?: string;
  wikiExtract?: string;
  sourceCategory?: string;
}

const CHOICE_TAG_PATTERNS: Record<CulturalItem['category'], readonly [string, RegExp][]> = {
  movies: [
    ['superhero', /\bsuperhero|comic book|marvel|dc comics|spider-man|batman|avengers|x-men\b/i],
    ['animated', /\banimated|animation|pixar|dreamworks|disney animated|walt disney animation|cgi\b/i],
    ['scifi', /\bscience fiction|sci-fi|cyberpunk|dystopian|space opera|alien|time travel\b/i],
    ['fantasy', /\bfantasy|wizard|magical|middle-earth|sword and sorcery\b/i],
    ['horror', /\bhorror|slasher|supernatural|zombie|haunted|vampire|ghost\b/i],
    ['thriller', /\bthriller|psychological|mystery|suspense|neo-noir|noir|espionage|spy\b/i],
    ['crime', /\bcrime|gangster|mafia|heist|mob|detective\b/i],
    ['action', /\baction|adventure|martial arts|spy|disaster\b/i],
    ['comedy', /\bcomedy|parody|satire|slapstick\b/i],
    ['romance', /\bromantic|romance|rom-com\b/i],
    ['war', /\bwar film|world war|military|vietnam|soldier\b/i],
    ['musical', /\bmusical\b/i],
    ['drama', /\bdrama|biographical|biopic|historical\b/i],
  ],
  music: [
    ['hiphop', /\bhip hop|hip-hop|rap|trap|boom bap|gangsta\b/i],
    ['rnb', /\br&b|soul|neo soul|funk|motown\b/i],
    ['pop', /\bpop\b|synth-pop|electropop|dance-pop|teen pop/i],
    ['rock', /\brock\b|alternative|indie|grunge|punk|post-punk|hard rock|classic rock/i],
    ['metal', /\bheavy metal|metal|thrash|doom|death metal\b/i],
    ['electronic', /\belectronic|edm|house|techno|ambient|idm|synth|dubstep|trip hop\b/i],
    ['country', /\bcountry|americana|bluegrass|folk\b/i],
    ['jazz', /\bjazz|bebop|bossa nova|swing|fusion\b/i],
    ['classical', /\bclassical|symphony|opera|baroque|orchestral\b/i],
    ['reggae', /\breggae|ska|dub\b/i],
    ['latin', /\blatin|reggaeton|salsa\b/i],
  ],
  books: [
    ['scifi', /\bscience fiction|sci-fi|cyberpunk|space opera|alien\b/i],
    ['dystopian', /\bdystopian|post-apocalyptic|totalitarian\b/i],
    ['fantasy', /\bfantasy|high fantasy|magic|wizard|dragon\b/i],
    ['horror', /\bhorror|gothic|vampire|monster|supernatural\b/i],
    ['mystery', /\bmystery|detective|crime|thriller|noir|espionage\b/i],
    ['romance', /\bromance|regency|love story\b/i],
    ['ya', /\byoung adult|children'?s|middle-grade|coming-of-age|bildungsroman\b/i],
    ['historical', /\bhistorical|war novel|epic|period\b/i],
    ['ancient', /\bancient|greek|roman|chinese classic|religious|scripture|treatise|epic poem|dialogue|medieval|philosophy\b/i],
    ['modernist', /\bmodernist|postmodern|literary fiction|satire|realist\b/i],
  ],
  art: [
    ['renaissance', /\brenaissance|mannerism|high renaissance|early renaissance\b/i],
    ['baroque', /\bbaroque|rococo|chiaroscuro\b/i],
    ['neoclassical', /\bneoclassical|academic|romanticism|romantic\b/i],
    ['impressionism', /\bimpressionis|post-impressionis|pointillis\b/i],
    ['expressionism', /\bexpressionis|fauvis|german expression\b/i],
    ['surrealism', /\bsurrealis|dada|dreamlike\b/i],
    ['cubism', /\bcubis|futuris|modernis\b/i],
    ['popart', /\bpop art|street art|contemporary|minimalis|abstract\b/i],
    ['dutch', /\bdutch golden age|flemish|northern renaissance\b/i],
    ['portrait', /\bportrait|self-portrait\b/i],
    ['landscape', /\blandscape|seascape|pastoral\b/i],
  ],
};

function extractChoiceTags(
  category: CulturalItem['category'],
  genre?: string,
  extract?: string
): Set<string> {
  const sample = `${genre || ''} ${(extract || '').slice(0, 260)}`;
  const tags = new Set<string>();
  const rules = CHOICE_TAG_PATTERNS[category] || [];
  for (const [name, re] of rules) {
    if (re.test(sample)) tags.add(name);
  }
  return tags;
}

const TITLE_ROOT_STOPWORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'into',
  'that',
  'this',
  'your',
  'over',
  'under',
  'part',
  'book',
  'film',
  'movie',
  'song',
  'album',
  'love',
  'life',
  'time',
  'night',
  'world',
  'house',
  'city',
  'portrait',
]);

function extractTitleRoots(title: string): Set<string> {
  const words = (title || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 4 && !TITLE_ROOT_STOPWORDS.has(w));
  return new Set(words);
}

/**
 * Scores how close a distractor candidate is to the target item (higher = harder & more plausible).
 */
export function scoreDistractorCloseness(
  target: CulturalItem,
  candidate: EasyDistractorSource
): number {
  let score = 0;

  // 1. Era-normalized year proximity
  if (typeof candidate.year === 'number' && Number.isFinite(candidate.year)) {
    const yrScale =
      target.year < 0
        ? 12
        : target.year < 1200
        ? 8
        : target.year < 1600
        ? 4
        : target.year < 1800
        ? 2
        : 1;
    const effDiff = Math.abs(candidate.year - target.year) / yrScale;
    if (effDiff <= 3) score += 38;
    else if (effDiff <= 7) score += 30;
    else if (effDiff <= 14) score += 21;
    else if (effDiff <= 25) score += 12;
    else if (effDiff <= 40) score += 5;
    else if (effDiff > 60) score -= 6;
  }

  // 2. Same Wikipedia source category
  if (
    target.sourceCategory &&
    candidate.sourceCategory &&
    target.sourceCategory === candidate.sourceCategory
  ) {
    score += 26;
  }

  // 3. Genre / movement / style tag overlap + mismatch penalty
  const targetTags = extractChoiceTags(target.category, target.genreOrMovement, target.wikiExtract);
  const candTags = extractChoiceTags(target.category, candidate.genreOrMovement, candidate.wikiExtract);
  if (targetTags.size > 0 && candTags.size > 0) {
    let shared = 0;
    for (const tag of targetTags) {
      if (candTags.has(tag)) shared++;
    }
    if (shared === 1) score += 16;
    else if (shared === 2) score += 28;
    else if (shared >= 3) score += 34;

    if (target.category === 'movies' && targetTags.has('animated') !== candTags.has('animated')) {
      score -= 22;
    } else if (
      target.category === 'music' &&
      ((targetTags.has('hiphop') && (candTags.has('country') || candTags.has('classical'))) ||
        (candTags.has('hiphop') && (targetTags.has('country') || targetTags.has('classical'))))
    ) {
      score -= 22;
    } else if (
      target.category === 'books' &&
      ((targetTags.has('ya') && candTags.has('ancient')) ||
        (candTags.has('ya') && targetTags.has('ancient')))
    ) {
      score -= 22;
    } else if (
      target.category === 'art' &&
      ((targetTags.has('renaissance') || targetTags.has('baroque')) && candTags.has('popart') ||
        (candTags.has('renaissance') || candTags.has('baroque')) && targetTags.has('popart'))
    ) {
      score -= 22;
    }
  }

  // 4. Same creator (strong decoy, capped dynamically at 1..2 during selection)
  const tCreator = target.creator.trim().toLowerCase();
  const cCreator = (candidate.creator || '').trim().toLowerCase();
  if (tCreator && cCreator && tCreator === cCreator) {
    score += 32;
  }

  // 5. Shared title root word (sequels, franchises, shared motifs)
  const targetRoots = extractTitleRoots(target.title);
  const candRoots = extractTitleRoots(candidate.title);
  for (const r of targetRoots) {
    if (candRoots.has(r)) {
      score += 38;
      break;
    }
  }

  return score;
}

export interface EasyOptionsConfig {
  usedCounts?: Readonly<Record<string, number>>;
  futureTargetKeys?: ReadonlySet<string>;
  excludeOptionKeys?: ReadonlySet<string>;
  seenCheck?: (entry: EasyDistractorSource) => boolean;
}

export function toEasyOptionKey(title: string, creator: string): string {
  return `${(title || '').trim().toLowerCase()}--${(creator || '').trim().toLowerCase()}`;
}

/**
 * Generates varied 4 multiple-choice options for Easy mode.
 * Draws distractors from the live random pool first, only falling back to static/stored
 * distractors if fewer than 3 live items are available.
 * Excludes played/queued Questions (`excludeOptionKeys`) and deprioritizes recently shown
 * or previously seen distractors (`usedCounts`, `seenCheck`) so options never repeat across rounds.
 * When `deterministicSeed` is supplied (Multiplayer mode), canonical sorting + Mulberry32
 * produces the exact same year choices, distractors, and button order across every player.
 */
export function generateEasyOptions(
  targetItem: CulturalItem,
  livePoolItems: readonly EasyDistractorSource[],
  deterministicSeed?: string,
  fallbackCatalogItems: readonly CulturalItem[] = [],
  config: EasyOptionsConfig = {}
): EasyRoundOptions {
  const makeStream = (suffix: string): (() => number) => {
    if (!deterministicSeed) return Math.random;
    const prng = createSeededRng(`${deterministicSeed}:${suffix}`);
    // Warm up Mulberry32 state so sequential round/slot seeds have full bit avalanche
    prng();
    prng();
    prng();
    prng();
    return prng;
  };
  const yearRng = makeStream('years');
  const pickRng = makeStream('pick');
  const orderRng = makeStream('order');
  const { usedCounts = {}, futureTargetKeys, excludeOptionKeys, seenCheck } = config;

  // 1. Dynamic Year Generation across all 4 relative-rank spreads, then unbiased shuffle across all 4 slots
  const catMinYear =
    targetItem.category === 'music'
      ? Math.min(1950, targetItem.year)
      : targetItem.category === 'movies'
      ? Math.min(1920, targetItem.year)
      : targetItem.category === 'books'
      ? Math.min(-1200, targetItem.year)
      : Math.min(1400, targetItem.year);
  const maxYearBound = 2026;

  const skipZeroYear = (yr: number): number => {
    if (yr !== 0) return yr;
    return targetItem.year < 0 ? -1 : 1;
  };

  const eraOffsetScale =
    targetItem.year < 0
      ? 10
      : targetItem.year < 1200
      ? 6
      : targetItem.year < 1600
      ? 3
      : targetItem.year < 1800
      ? 1.5
      : 1;

  const yearsSet = new Set<number>();
  yearsSet.add(targetItem.year);

  const offsetCombos = [
    // Target earliest of the 4 (when bounds permit)
    [+2, +5, +8],
    [+2, +6, +10],
    [+3, +6, +11],
    [+1, +4, +8],
    // Target 2nd earliest
    [-3, +2, +6],
    [-4, +2, +5],
    [-2, +3, +7],
    [-5, +3, +7],
    // Target 3rd earliest
    [-6, -2, +3],
    [-5, -2, +4],
    [-7, -3, +2],
    [-8, -3, +3],
    // Target latest of the 4 (when bounds permit)
    [-8, -5, -2],
    [-10, -6, -2],
    [-9, -4, -1],
    [-11, -6, -3],
  ];

  const scaledCombos = offsetCombos.map(combo =>
    combo.map(off => Math.round(off * eraOffsetScale))
  );

  const validCombos = scaledCombos.filter(combo =>
    combo.every(
      off => targetItem.year + off >= catMinYear && targetItem.year + off <= maxYearBound
    )
  );
  const comboPool = validCombos.length > 0 ? validCombos : scaledCombos;
  const chosenCombo = comboPool[Math.floor(yearRng() * comboPool.length)];
  const jitterSpan = Math.max(1, Math.round(1 * eraOffsetScale));
  const jitter = () => Math.floor(yearRng() * (jitterSpan * 2 + 1)) - jitterSpan;

  for (const off of chosenCombo) {
    const candidate = skipZeroYear(targetItem.year + off + jitter());
    if (candidate >= catMinYear && candidate <= maxYearBound && !yearsSet.has(candidate)) {
      yearsSet.add(candidate);
    }
  }

  // Fallback random nearby years first (clamped to category range), then full category span
  let nearbyAttempts = 0;
  const nearbyRadius = Math.max(10, Math.round(10 * eraOffsetScale));
  while (yearsSet.size < 4 && nearbyAttempts < 40) {
    nearbyAttempts++;
    const delta = Math.floor(yearRng() * (nearbyRadius * 2 + 1)) - nearbyRadius;
    const candidate = skipZeroYear(targetItem.year + delta);
    if (candidate >= catMinYear && candidate <= maxYearBound && !yearsSet.has(candidate)) {
      yearsSet.add(candidate);
    }
  }

  while (yearsSet.size < 4) {
    const span = Math.max(10, maxYearBound - catMinYear + 1);
    const randomYear = skipZeroYear(catMinYear + Math.floor(yearRng() * span));
    if (!yearsSet.has(randomYear)) {
      yearsSet.add(randomYear);
    }
  }

  const years = seededShuffle(Array.from(yearsSet), yearRng);

  // 2. Identification Choices: Live Random Pool FIRST, stored fallback ONLY if < 3 available
  const targetTitleLower = targetItem.title.trim().toLowerCase();
  const targetCreatorLower = targetItem.creator.trim().toLowerCase();
  const targetSlugLower = (targetItem.wikiSlug || '').trim().toLowerCase();
  const targetKey = toEasyOptionKey(targetItem.title, targetItem.creator);

  const isSameWorkTitle = (title: string) =>
    (title || '').trim().toLowerCase() === targetTitleLower;

  const isEligibleDistractor = (
    d: EasyDistractorSource,
    allowSameCreator: boolean = false,
    enforceExcludeKeys: boolean = true
  ) => {
    if (d.category && d.category !== targetItem.category) return false;
    if (d.id && d.id === targetItem.id) return false;
    const entrySlugLower = (d.slug || d.wikiSlug || '').trim().toLowerCase();
    if (targetSlugLower && entrySlugLower && entrySlugLower === targetSlugLower) return false;
    const entryPageId = d.pageId ?? d.wikiPageId;
    if (targetItem.wikiPageId && entryPageId && entryPageId === targetItem.wikiPageId) return false;
    const tLower = (d.title || '').trim().toLowerCase();
    const cLower = (d.creator || '').trim().toLowerCase();
    if (!tLower || !cLower) return false;
    if (
      (targetItem.category === 'books' || targetItem.category === 'movies') &&
      hasNonEnglishTitleMarkers(d.title, '', targetItem.category)
    ) {
      return false;
    }
    if (isSameWorkTitle(tLower)) return false;
    const optKey = toEasyOptionKey(d.title, d.creator);
    if (optKey === targetKey) return false;
    if (enforceExcludeKeys && excludeOptionKeys?.has(optKey)) return false;
    if (!allowSameCreator && cLower === targetCreatorLower) return false;
    return true;
  };

  interface CollectedDistractor {
    title: string;
    creator: string;
    category: CulturalItem['category'];
    year?: number;
    slug?: string;
    pageId?: number;
    image?: string;
    genreOrMovement?: string;
    wikiExtract?: string;
    sourceCategory?: string;
  }

  const collectPool = (
    items: readonly EasyDistractorSource[],
    allowSameCreator: boolean,
    enforceExcludeKeys: boolean = true
  ): CollectedDistractor[] => {
    const map = new Map<string, CollectedDistractor>();
    for (const entry of items || []) {
      if (!isEligibleDistractor(entry, allowSameCreator, enforceExcludeKeys)) continue;
      const key = toEasyOptionKey(entry.title, entry.creator);
      const entrySlug = entry.slug || entry.wikiSlug;
      const entryPageId = entry.pageId ?? entry.wikiPageId;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          title: entry.title.trim(),
          creator: entry.creator.trim(),
          category: entry.category || targetItem.category,
          ...(typeof entry.year === 'number' ? { year: entry.year } : {}),
          ...(entrySlug ? { slug: entrySlug } : {}),
          ...(entryPageId ? { pageId: entryPageId } : {}),
          ...(entry.image ? { image: entry.image } : {}),
          ...(entry.genreOrMovement ? { genreOrMovement: entry.genreOrMovement } : {}),
          ...(entry.wikiExtract ? { wikiExtract: entry.wikiExtract } : {}),
          ...(entry.sourceCategory ? { sourceCategory: entry.sourceCategory } : {}),
        });
      } else if (
        (!existing.slug && entrySlug) ||
        (!existing.pageId && entryPageId) ||
        (!existing.image && entry.image) ||
        (existing.year === undefined && typeof entry.year === 'number') ||
        (!existing.genreOrMovement && entry.genreOrMovement) ||
        (!existing.sourceCategory && entry.sourceCategory)
      ) {
        map.set(key, {
          ...existing,
          year: existing.year ?? entry.year,
          slug: existing.slug || entrySlug,
          pageId: existing.pageId || entryPageId,
          image: existing.image || entry.image,
          genreOrMovement: existing.genreOrMovement || entry.genreOrMovement,
          wikiExtract: existing.wikiExtract || entry.wikiExtract,
          sourceCategory: existing.sourceCategory || entry.sourceCategory,
        });
      }
    }
    const list = Array.from(map.values());
    if (deterministicSeed) {
      list.sort((a, b) => `${a.title}--${a.creator}`.localeCompare(`${b.title}--${b.creator}`));
    }
    return list;
  };

  const chosenDistractors: CollectedDistractor[] = [];
  const seenKeys = new Set<string>();
  let sameCreatorPickedCount = 0;
  const maxSameCreator = pickRng() < 0.65 ? 2 : 1;

  const pickFrom = (list: CollectedDistractor[], enforceSameCreatorCap: boolean = true) => {
    // Partition by (usage count / seen status, upcoming manifest target) so fresh distractors always appear before repeats
    const buckets = new Map<number, CollectedDistractor[]>();
    for (const d of list) {
      const key = toEasyOptionKey(d.title, d.creator);
      const count = usedCounts[key] || 0;
      const effectiveCount = count === 0 && seenCheck?.(d) ? 1 : count;
      const futurePenalty = futureTargetKeys?.has(key) ? 1 : 0;
      const rankScore = effectiveCount * 2 + futurePenalty;
      const bucket = buckets.get(rankScore);
      if (bucket) {
        bucket.push(d);
      } else {
        buckets.set(rankScore, [d]);
      }
    }

    const sortedRanks = Array.from(buckets.keys()).sort((a, b) => a - b);
    for (const rank of sortedRanks) {
      if (chosenDistractors.length >= 3) break;
      const scored = buckets.get(rank)!.map(d => ({
        d,
        score: scoreDistractorCloseness(targetItem, d) + (pickRng() * 8 - 4),
      }));
      scored.sort(
        (a, b) =>
          b.score - a.score ||
          `${a.d.title}--${a.d.creator}`.localeCompare(`${b.d.title}--${b.d.creator}`)
      );
      const hasOtherCreator = scored.some(
        s => s.d.creator.trim().toLowerCase() !== targetCreatorLower
      );
      for (const { d } of scored) {
        const key = toEasyOptionKey(d.title, d.creator);
        if (seenKeys.has(key)) continue;
        const isSameCreator = d.creator.trim().toLowerCase() === targetCreatorLower;
        if (
          enforceSameCreatorCap &&
          isSameCreator &&
          sameCreatorPickedCount >= maxSameCreator &&
          hasOtherCreator
        ) {
          continue;
        }
        seenKeys.add(key);
        if (isSameCreator) sameCreatorPickedCount++;
        chosenDistractors.push(d);
        if (chosenDistractors.length >= 3) break;
      }
    }
  };

  // Tier 1: Live pool items ranked by closeness (allowing up to 1 same-creator distractor)
  pickFrom(collectPool(livePoolItems, true, true), true);

  // Tier 2: Relax same-creator cap if still under 3 live distractors
  if (chosenDistractors.length < 3) {
    pickFrom(collectPool(livePoolItems, true, true), false);
  }

  const buildFallbackPool = () => {
    const staticFallbackPool =
      targetItem.category === 'music'
        ? MUSIC_DISTRACTORS
        : targetItem.category === 'books'
        ? BOOKS_DISTRACTORS
        : targetItem.category === 'movies'
        ? MOVIES_DISTRACTORS
        : ART_DISTRACTORS;

    const storedCatalog = (fallbackCatalogItems || [])
      .filter(it => it.category === targetItem.category && it.id !== targetItem.id)
      .map(it => ({
        title: it.title,
        creator: it.creator,
        category: it.category,
        year: it.year,
        slug: it.wikiSlug,
        pageId: it.wikiPageId,
        image: it.image,
        genreOrMovement: it.genreOrMovement,
        wikiExtract: it.wikiExtract,
        sourceCategory: it.sourceCategory,
      }));

    return [...storedCatalog, ...staticFallbackPool.map(s => ({ ...s, category: targetItem.category }))];
  };

  // Tier 3: Offline fallback only if the live random pool yielded fewer than 3 non-excluded distractors
  if (chosenDistractors.length < 3) {
    pickFrom(collectPool(buildFallbackPool(), true, true), true);
  }

  // Tier 4: Emergency relaxation if an isolated tiny pool exhausted all non-excluded items
  if (chosenDistractors.length < 3) {
    pickFrom(collectPool(livePoolItems, true, false), false);
  }
  if (chosenDistractors.length < 3) {
    pickFrom(collectPool(buildFallbackPool(), true, false), false);
  }

  const rawIdentifications = [
    {
      title: targetItem.title,
      creator: targetItem.creator,
      label: `${targetItem.title} - ${targetItem.creator}`,
      isCorrect: true,
      category: targetItem.category,
    },
    ...chosenDistractors.map(d => ({
      title: d.title,
      creator: d.creator,
      label: `${d.title} - ${d.creator}`,
      isCorrect: false,
      category: d.category,
      ...(d.slug ? { slug: d.slug } : {}),
      ...(d.pageId ? { pageId: d.pageId } : {}),
      ...(d.image ? { image: d.image } : {}),
    })),
  ];

  const identifications = seededShuffle(rawIdentifications, orderRng);

  return {
    years,
    identifications,
  };
}

/**
 * Deterministically generates Multiplayer Easy choices across rounds 0..roundIndex so
 * distractors never repeat back-to-back, Questions never leak into Easy options, and all
 * players in the same room still receive the exact same 4 choices on every round.
 */
export function generateMultiplayerEasyOptionsForRound(
  targetItem: CulturalItem,
  challenge: {
    id: string;
    manifest?: readonly EasyDistractorSource[];
    distractors?: readonly EasyDistractorSource[];
  },
  roundIndex: number,
  fallbackLivePool: readonly EasyDistractorSource[],
  fallbackCatalogItems: readonly CulturalItem[],
  priorRoundItems: readonly CulturalItem[] = []
): EasyRoundOptions {
  const manifest = challenge.manifest || [];
  const questionKeys = new Set<string>();
  questionKeys.add(toEasyOptionKey(targetItem.title, targetItem.creator));
  for (const m of manifest) {
    if (m.title && m.creator) {
      questionKeys.add(toEasyOptionKey(m.title, m.creator));
    }
  }
  for (const prev of priorRoundItems) {
    questionKeys.add(toEasyOptionKey(prev.title, prev.creator));
  }

  // Forever Easy (and sparse Classic fallback) pre-attaches 3 deterministic room distractors onto `targetItem.mpDistractors`
  if (targetItem.mpDistractors && targetItem.mpDistractors.length >= 3) {
    return generateEasyOptions(
      targetItem,
      targetItem.mpDistractors,
      `${challenge.id}:easy:${roundIndex}`,
      fallbackCatalogItems,
      { excludeOptionKeys: questionKeys }
    );
  }

  const lockedDistractors: EasyDistractorSource[] = [...(challenge.distractors || [])];

  const countUnusedLockedFor = (
    stepCat: CulturalItem['category'],
    stepTitleLower: string,
    usedCounts: Readonly<Record<string, number>>
  ): number =>
    new Set(
      lockedDistractors
        .filter(d => {
          if (d.category && d.category !== stepCat) return false;
          if (!d.title || !d.creator) return false;
          if (d.title.trim().toLowerCase() === stepTitleLower) return false;
          const k = toEasyOptionKey(d.title, d.creator);
          if (questionKeys.has(k)) return false;
          if ((usedCounts[k] || 0) > 0) return false;
          return true;
        })
        .map(d => toEasyOptionKey(d.title, d.creator))
    ).size;

  const initialUsed: Record<string, number> = {};
  if (manifest.length === 0) {
    const hasEnoughLocked =
      countUnusedLockedFor(targetItem.category, targetItem.title.trim().toLowerCase(), initialUsed) >= 3;
    const pool = hasEnoughLocked ? lockedDistractors : [...lockedDistractors, ...fallbackLivePool];
    return generateEasyOptions(
      targetItem,
      pool,
      `${challenge.id}:easy:${roundIndex}`,
      fallbackCatalogItems,
      { excludeOptionKeys: questionKeys }
    );
  }

  const usedCounts: Record<string, number> = {};
  const maxStep = Math.min(roundIndex, manifest.length - 1);

  for (let k = 0; k <= maxStep; k++) {
    const stepCat = (manifest[k].category || targetItem.category) as CulturalItem['category'];
    const stepItem: CulturalItem =
      k === roundIndex
        ? targetItem
        : {
            ...targetItem,
            id: `step-${k}-${manifest[k].slug || manifest[k].title}`,
            category: stepCat,
            title: manifest[k].title || targetItem.title,
            creator: manifest[k].creator || targetItem.creator,
            year: manifest[k].year || targetItem.year,
          };

    const unusedLocked = countUnusedLockedFor(
      stepCat,
      stepItem.title.trim().toLowerCase(),
      usedCounts
    );
    const stepPool =
      unusedLocked >= 3 ? lockedDistractors : [...lockedDistractors, ...fallbackLivePool];

    const opts = generateEasyOptions(
      stepItem,
      stepPool,
      `${challenge.id}:easy:${k}`,
      fallbackCatalogItems,
      { usedCounts, excludeOptionKeys: questionKeys }
    );

    if (roundIndex < manifest.length && k === roundIndex) {
      return opts;
    }

    const stepKey = toEasyOptionKey(stepItem.title, stepItem.creator);
    usedCounts[stepKey] = (usedCounts[stepKey] || 0) + 1;
    for (const choice of opts.identifications) {
      if (!choice.isCorrect) {
        const ck = toEasyOptionKey(choice.title, choice.creator);
        usedCounts[ck] = (usedCounts[ck] || 0) + 1;
      }
    }
  }

  const remainingLocked = countUnusedLockedFor(
    targetItem.category,
    targetItem.title.trim().toLowerCase(),
    usedCounts
  );
  const deepPool =
    remainingLocked >= 3 ? lockedDistractors : [...lockedDistractors, ...fallbackLivePool];

  return generateEasyOptions(
    targetItem,
    deepPool,
    `${challenge.id}:easy:${roundIndex}`,
    fallbackCatalogItems,
    { usedCounts, excludeOptionKeys: questionKeys }
  );
}

const GENERIC_GENRE_PATTERNS =
  /^(?:studio album|album|debut album|debut studio album|live album|compilation album|soundtrack album|single|song|track|ep|novel|debut novel|book|short story|poem|play|painting|oil painting|oil on canvas painting|fresco|mural|artwork|work|masterwork|literature|album \/ hit|album \/ track)$/i;

const WIKI_BOILERPLATE_CLUE_PATTERNS =
  /^(?:(?:a|an|the)\s+)?(?:\d+(?:st|nd|rd|th)\s+)?(?:studio album|debut album|live album|album|single|song|ep|novel|debut novel|book|painting|oil on canvas painting|oil painting|fresco|work)\b/i;

export function getBroadEraLabel(year: number): string {
  if (year < -500) return 'Ancient World (Early Antiquity)';
  if (year < 0) return 'Classical Antiquity (BCE)';
  if (year < 500) return 'Late Antiquity (CE)';
  if (year < 1000) return 'Early Middle Ages';
  if (year < 1300) return 'High Middle Ages';
  if (year < 1500) return 'Late Medieval / Early Renaissance';
  if (year < 1600) return '16th-Century Era';
  if (year < 1700) return '17th-Century Era';
  if (year < 1800) return '18th-Century Era';
  if (year < 1835) return 'Early 19th Century';
  if (year < 1870) return 'Mid-19th Century';
  if (year < 1900) return 'Late 19th Century';
  if (year < 1935) return 'Early 20th Century';
  if (year < 1970) return 'Mid-20th Century';
  if (year < 2000) return 'Late 20th Century';
  if (year < 2010) return 'Early 21st Century';
  return 'Modern 21st Century';
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function stripYearSpoilers(text: string, targetYear?: number): string {
  if (!text) return '';

  const months =
    '(?:january|february|march|april|may|june|july|august|september|october|november|december)';
  const yearToken = '(?:(?:c\\.\\s*)?\\d{1,4}\\s*(?:bce|bc|ce|ad)|1[0-9]{3}s?|20[0-2]\\ds?)';
  const singleDate = `(?:${months}(?:\\s+\\d{1,2})?|\\d{1,2}\\s+${months})`;
  const multiDate = `(?:${singleDate}(?:(?:,\\s*|\\s+(?:and|to)\\s+|\\s*[-–—]\\s*)${singleDate})*)`;
  const optionalMultiDatePrefix = `(?:${multiDate},?\\s+)?`;

  let cleaned = text
    // Parenthetical years/dates like (1981), (c. 1889), (May 1967), (15 September 2023), (1981–1982)
    .replace(
      new RegExp(
        `\\(\\s*(?:c\\.|circa|ca\\.|published|released|painted|recorded|written|completed)?\\s*${optionalMultiDatePrefix}${yearToken}(?:\\s*[-–—]\\s*${optionalMultiDatePrefix}${yearToken})?\\s*\\)`,
        'gi'
      ),
      ''
    )
    // Action + preposition + date/year clauses
    .replace(
      new RegExp(
        `(?:,\\s*)?\\b(?:released|published|painted|completed|recorded|written|composed|debuted|issued|created)\\s+(?:on|in|around|circa|ca\\.)\\s+(?:the\\s+)?(?:(?:early|mid|late)\\s+)?${optionalMultiDatePrefix}${yearToken}\\b`,
        'gi'
      ),
      ''
    )
    // Preposition + optional month/day + year
    .replace(
      new RegExp(
        `\\b(?:in|from|on|of|around|circa|ca\\.|since|during|after|before|until)\\s+(?:the\\s+(?:year\\s+)?)?${optionalMultiDatePrefix}${yearToken}\\b`,
        'gi'
      ),
      ''
    )
    // Bare date + calendar year (1400-2029)
    .replace(new RegExp(`(?:${optionalMultiDatePrefix})?\\b${yearToken}\\b`, 'gi'), '');

  if (targetYear && Number.isFinite(targetYear)) {
    const absY = Math.abs(Math.round(targetYear));
    if (targetYear < 0) {
      cleaned = cleaned.replace(new RegExp(`\\b${absY}\\s*(?:bce|bc)\\b`, 'gi'), '');
    } else if (targetYear < 1000) {
      cleaned = cleaned.replace(new RegExp(`\\b${absY}\\s*(?:ce|ad)\\b`, 'gi'), '');
      cleaned = cleaned.replace(new RegExp(`\\b(?:ce|ad)\\s*${absY}\\b`, 'gi'), '');
    } else {
      cleaned = cleaned.replace(new RegExp(`\\b${absY}s?\\b`, 'g'), '');
    }
  }

  return cleaned
    .replace(/\(\s*\)/g, '')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/,\s*,+/g, ',')
    .replace(/,\s*and\s+(released|published|painted|completed|recorded|written|issued)\b/gi, ', $1')
    .replace(/,\s*\./g, '.')
    .replace(/\.\s*\./g, '.')
    .replace(/^\s*[,.;:\-–—]+\s*/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const CREATOR_ROLE_NOUN_GROUP =
  '(?:[a-z]{3,}(?:ist|er|ian)|author|painter|writer|director|filmmaker|singer|composer|producer|novelist|poet|band|group|duo|trio|collective|orchestra|ensemble)';

function redactWorkIdentifiers(
  text: string,
  item: Pick<Partial<CulturalItem>, 'title' | 'creator' | 'altTitles' | 'altCreators'>
): string {
  let out = text;

  const expandedTitles = [item.title, ...(item.altTitles || [])]
    .filter((t): t is string => Boolean(t && t.trim().length > 2))
    .flatMap(t => {
      const strippedParens = t.replace(/\s*\([^)]+\)\s*$/, '').trim();
      return strippedParens && strippedParens.length > 2 && strippedParens !== t.trim()
        ? [t.trim(), strippedParens]
        : [t.trim()];
    });

  const titles = Array.from(new Set(expandedTitles)).sort((a, b) => b.length - a.length);

  for (const title of titles) {
    out = out.replace(new RegExp(`\\b${escapeRegExp(title)}\\b`, 'gi'), 'this work');
  }

  const creators = [item.creator, ...(item.altCreators || [])]
    .filter(
      (c): c is string =>
        Boolean(
          c &&
            c.trim().length > 2 &&
            !/^(?:acclaimed|famous|master)/i.test(c.trim())
        )
    )
    .sort((a, b) => b.length - a.length);

  for (const creator of creators) {
    const escapedCreator = escapeRegExp(creator.trim());
    out = out.replace(
      new RegExp(`\\b(${CREATOR_ROLE_NOUN_GROUP})\\s+${escapedCreator}\\b`, 'gi'),
      '$1'
    );
    out = out.replace(new RegExp(`\\bby\\s+(?:the\\s+)?${escapedCreator}\\b`, 'gi'), '');
    out = out.replace(new RegExp(`\\b${escapedCreator}\\b`, 'gi'), 'the creator');
  }

  return out
    .replace(
      new RegExp(`\\bby\\s+([a-z][a-z\\s-]{1,35}\\b${CREATOR_ROLE_NOUN_GROUP})\\b`, 'gi'),
      'by a $1'
    )
    .replace(/\bby\s+a\s+(?:the|a|an)\s+/gi, 'by a ')
    .replace(/\bby\s+a\s+([aeiou])/gi, 'by an $1')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/,\s*,+/g, ',')
    .replace(/,\s*\./g, '.')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function sanitizeWikiGenre(
  rawDescription: string | undefined,
  category: CulturalItem['category'],
  targetYear?: number
): string {
  const fallback =
    category === 'music'
      ? 'Album / Track'
      : category === 'books'
      ? 'Literature'
      : category === 'movies'
      ? 'Feature Film'
      : 'Art Masterwork';
  if (!rawDescription) return fallback;

  let cleaned = stripYearSpoilers(rawDescription, targetYear)
    .replace(/\bby\s+.+$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!cleaned || cleaned.length < 3 || GENERIC_GENRE_PATTERNS.test(cleaned)) {
    return fallback;
  }

  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function isThinClueText(
  cleanedText: string,
  item: Pick<Partial<CulturalItem>, 'title' | 'creator'>
): boolean {
  if (!cleanedText || cleanedText.length < 24) return true;
  if (/^famous\s+(?:music|books|art|movies)\s+piece\.?$/i.test(cleanedText)) return true;

  let withoutCreator = cleanedText;
  if (item.creator && item.creator.trim().length > 2) {
    withoutCreator = withoutCreator.replace(
      new RegExp(`\\b(?:by\\s+)?${escapeRegExp(item.creator.trim())}\\b`, 'gi'),
      ''
    );
  }
  withoutCreator = withoutCreator.replace(/\bby\s+[^,.]+$/i, '').trim();

  if (withoutCreator.length < 18) return true;
  if (WIKI_BOILERPLATE_CLUE_PATTERNS.test(withoutCreator) && withoutCreator.length < 48) {
    return true;
  }
  return false;
}

export function sanitizeWikiHint(params: {
  category: CulturalItem['category'];
  title?: string;
  creator?: string;
  year?: number;
  rawDescription?: string;
  wikiExtract?: string;
  altTitles?: string[];
  altCreators?: string[];
}): string {
  const { category, title, creator, year, rawDescription, wikiExtract, altTitles, altCreators } = params;

  const scrubbedDesc = stripYearSpoilers(rawDescription || '', year);
  if (scrubbedDesc && !isThinClueText(scrubbedDesc, { title, creator })) {
    const redactedDesc = redactWorkIdentifiers(scrubbedDesc, {
      title,
      creator,
      altTitles,
      altCreators,
    });
    if (redactedDesc.length >= 24) {
      return redactedDesc;
    }
  }

  if (wikiExtract) {
    const rawSentences = wikiExtract
      .split(/(?<=[.!?])\s+(?=[A-Z0-9"“‘'])/)
      .map(s => s.trim())
      .filter(Boolean);

    // Prefer later descriptive sentences first, then redacted sentence 1
    const orderedSentences =
      rawSentences.length > 1 ? [...rawSentences.slice(1), rawSentences[0]] : rawSentences;

    for (const sentence of orderedSentences) {
      let cleaned = stripYearSpoilers(sentence, year);
      cleaned = redactWorkIdentifiers(cleaned, { title, creator, altTitles, altCreators });
      cleaned = cleaned.replace(/^this work\s+is\s+(?:the\s+|a\s+|an\s+)?/i, '');
      cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);

      if (cleaned.length >= 28 && !GENERIC_GENRE_PATTERNS.test(cleaned)) {
        return cleaned;
      }
    }
  }

  if (category === 'music') {
    return 'An influential release noted for its distinctive cover aesthetic and musical impact.';
  }
  if (category === 'books') {
    return 'A memorable literary work recognized for its distinctive storytelling and cultural footprint.';
  }
  if (category === 'movies') {
    return 'A notable film recognized for its distinctive visual style and storytelling.';
  }
  return 'A celebrated visual work recognized for its distinctive composition and palette.';
}

export function generateQuirkyHint(item: CulturalItem): { riddle: string; initials: string } {
  const maskWord = (word: string) => {
    if (word.length <= 2) return word;
    return word[0] + '_'.repeat(word.length - 1);
  };

  const creatorMasked = item.creator.split(/\s+/).map(maskWord).join(' ');
  const titleMasked = item.title.split(/\s+/).map(maskWord).join(' ');

  const initials = `${titleMasked} by ${creatorMasked}`;
  const eraLabel = getBroadEraLabel(item.year);

  const cleanGenre = stripYearSpoilers(item.genreOrMovement || '', item.year)
    .replace(/\bby\s+.+$/i, '')
    .trim();
  const displayGenre =
    cleanGenre && !GENERIC_GENRE_PATTERNS.test(cleanGenre) ? ` • ${cleanGenre}` : '';

  const scrubbedHint1 = stripYearSpoilers(item.hint1 || '', item.year);
  let clueBody = scrubbedHint1;

  if (isThinClueText(scrubbedHint1, item)) {
    clueBody = sanitizeWikiHint({
      category: item.category,
      title: item.title,
      creator: item.creator,
      year: item.year,
      rawDescription: item.hint1,
      wikiExtract: item.wikiExtract || item.trivia,
      altTitles: item.altTitles,
      altCreators: item.altCreators,
    });
  }

  // Final safeguard: never allow the target year or any 4-digit release year inside the clue
  const safeClueBody = stripYearSpoilers(clueBody, item.year);

  const categoryPrefixes: Record<CulturalItem['category'], string> = {
    music: `🎵 ${eraLabel}${displayGenre}`,
    books: `📚 ${eraLabel}${displayGenre}`,
    art: `🎨 ${eraLabel}${displayGenre}`,
    movies: `🎬 ${eraLabel}${displayGenre}`,
  };

  const prefix = categoryPrefixes[item.category] || eraLabel;
  const rawRiddle = safeClueBody ? `${prefix} — ${safeClueBody}` : prefix;

  return {
    riddle: stripYearSpoilers(rawRiddle, item.year),
    initials,
  };
}
