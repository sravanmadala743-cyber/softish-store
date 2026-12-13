import { ArrowRight, Heart } from "lucide-react";
import { Link } from "react-router-dom";
import { SoftyPortrait } from "../components/SoftyPortrait";
import { useDocumentTitle } from "../hooks/useDocumentTitle";

export function WhoIsSoftyPage() {
  useDocumentTitle("The little dinosaur who found a home");
  return <main className="softy-story-page page-frame">
    <Link to="/discover" className="softy-back-link"><ArrowRight size={15} /> Back to the store</Link>
    <header className="softy-story-heading">
      <span className="eyebrow eyebrow--rule">A Softish story</span>
      <h1>The little dinosaur<br />who found a home</h1>
      <p className="softy-story-subtitle">The story of Softy</p>
    </header>
    <div className="softy-story-layout">
      <figure className="softy-story-art"><SoftyPortrait className="softy-story-portrait" alt="Softy hugs a pink heart-shaped plushie" loading="eager" /><figcaption>Softy, at home in Softish</figcaption></figure>
      <article className="softy-story-copy">
        <section><p>Long, long ago, in a little green valley hidden between enormous trees and rolling hills, a tiny dinosaur hatched from a little egg.</p>
          <p>He was smaller than the other dinosaurs. He had soft green skin, a round belly, tiny little spikes and two enormous curious eyes.</p>
          <p>But there was something rather unusual about him.</p>
          <p>While the other dinosaurs loved roaring, chasing and showing off how big and strong they were, this little dinosaur loved collecting pretty things, helping others and giving hugs.</p>
          <p>He carried a little pink heart-shaped plushie everywhere he went. Nobody knew where he got it. He simply couldn’t imagine going anywhere without it.</p>
          <p>The other dinosaurs called him Softy.</p>
        </section>
        <section><h2>A little dinosaur on a big adventure</h2>
          <p>One day, a terrible storm swept through the valley.</p>
          <p>The little trees bent, the rivers overflowed, and Softy got separated from everyone he knew.</p>
          <p>When the storm finally passed, Softy found himself somewhere completely unfamiliar.</p>
          <p>He wandered through forests, crossed little streams and explored places he had never seen before. He was scared sometimes, but he always hugged his little heart plushie whenever he felt lonely.</p>
          <p>Days passed.</p>
          <p>Then one evening, Softy noticed something strange.</p>
          <p>In the distance, he saw a little glowing sign. It said:</p>
          <blockquote>SOFTISH STORE</blockquote>
          <p>Curious as ever, Softy followed the light.</p>
        </section>
        <section><h2>The place called Softish</h2>
          <p>Softy discovered a wonderful place filled with people creating software, building games, sharing their ideas and making things that could help others.</p>
          <p>There were all kinds of creations — little indie projects, useful tools, exciting games and ambitious pieces of software.</p>
          <p>Softy didn’t understand everything he saw. He didn’t know what a download was, what a developer did or why computers needed so many updates.</p>
          <p>But he understood one thing.</p>
          <p>Everyone here was making something and sharing it with the world.</p>
          <p>And he loved that.</p>
          <p>Softy quietly settled near the entrance, watching people come and go. He was still a little lost, and he wasn’t sure whether he belonged there.</p>
          <p>Then someone noticed him.</p>
          <p>A tiny green dinosaur, hugging a pink heart plushie, sitting all alone.</p>
          <p>Instead of chasing him away, the people at Softish welcomed him. They gave him a warm place to stay, plenty of hugs and, most importantly, a new family.</p>
        </section>
        <section><h2>Softy becomes part of Softish</h2>
          <p>Softy never really left.</p>
          <p>He became the little heart of Softish Store.</p>
          <p>He watches over the place, welcomes new visitors, celebrates creators sharing their work and reminds everyone that technology should bring people together.</p>
          <p>He still carries his little pink heart everywhere. Sometimes he gets curious and explores things he probably shouldn’t. Sometimes he falls asleep while looking at new software. And sometimes he gives his heart plushie a hug just because.</p>
          <p>But whenever someone asks him where he came from, he has a simple answer:</p>
          <blockquote>“I was looking for a place to belong. And then I found Softish.”</blockquote>
          <p>And that’s how a little dinosaur found his forever home.</p>
          <p className="softy-story-welcome">Welcome to the family, Softy.<Heart size={17} fill="currentColor" aria-label="with love" /></p>
        </section>
        <footer className="softy-story-footer">Softish Store — <em>A little place for big ideas.</em></footer>
      </article>
    </div>
  </main>;
}

