
const questions = [
    {
        text: 'А когда с человеком может произойти дрожемент?',
        answers: [
            'Когда он влюбляется',
            'Когда он идет шопиться',
            'Когда он слышит смешную шутку',
            'Когда он боится, пугается'
        ],
        correct: [3],
        explanation: '«Дрожемент» - состояние крайнего напряжения и страха: «У меня всегда дрожемент в ногах, когда копы подходят».'
    },
    {
        text: 'Говорят, Антон заовнил всех. Это еще как понимать?',
        answers: [
            'Как так, заовнил? Ну и хамло. Кто с ним теперь дружить-то будет?',
            'Антон очень надоедливый и въедливый человек, всех задолбал',
            'Молодец, Антон, всех победил!',
            'Нет ничего плохого в том, что Антон тщательно выбирает себе друзей'
        ],
        correct: [2],
        explanation: '«Заовнить» происходит от английского own и означает «победить», «завладеть», «получить».'
    },
    {
        text: 'А фразу «заскамить мамонта» как понимать?',
        answers: [
            'Разозлить кого-то из родителей',
            'Увлекаться археологией',
            'Развести недотепу на деньги',
            'Оскорбить пожилого человека'
        ],
        correct: [2],
        explanation: '«Заскамить мамонта» - обмануть или развести на деньги. Мамонтами здесь называют доверчивых людей, часто пожилых, которых мошенники выбирают своей целью.'
    },
    {
        text: 'Кто такие бефефе?',
        answers: [
            'Вши?',
            'Милые котики, такие милые, что бефефе',
            'Лучшие друзья',
            'Люди, которые не держат слово'
        ],
        correct: [2],
        explanation: 'Бефефе - лучшие друзья. Слово образовано от английского выражения best friends forever - «лучшие друзья навсегда».'
    },
    {
        text: 'Что из перечисленного можно назвать крашем, если ты чиллишь в компании и вдруг залипаешь на кого-то?',
        answers: [
            'Человек, который тебе очень нравится и вызывает симпатию.',
            'Тот, на кого приятно смотреть и хочется общаться.',
            'Твоя сильно накрашенная подруга, которая переоценила свой макияж.',
            'Трэш в более мягкой интерпретации.'
        ],
        correct: [0, 1],
        explanation: '«Краш» - объект симпатии; «чиллить» - расслабляться, отдыхать; «залипать» - засматриваться или задумываться. В этом вопросе подходят два варианта - достаточно выбрать один.'
    }
];

const area = document.querySelector('#quiz-area');
const status = document.querySelector('#quiz-status');
const progress = document.querySelector('#quiz-progress');
const result = document.querySelector('#quiz-result');
const restart = document.querySelector('#quiz-restart');

let order;
let rows;
let answered;
let score;
let finished;
let timers = [];

function shuffle(items) {
    const copy = [...items];

    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }

    return copy;
}

function later(action, delay) {
    timers.push(setTimeout(action, delay));
}

function updateProgress() {
    progress.textContent = `Отвечено: ${answered} из ${order.length}`;
}

function startQuiz() {
    timers.forEach(clearTimeout);
    timers = [];

    order = shuffle(questions);
    rows = [];
    answered = 0;
    score = 0;
    finished = false;

    area.replaceChildren();
    result.hidden = true;
    result.textContent = '';
    status.textContent = 'Выберите вопрос';
    updateProgress();

    order.forEach((question, index) => {
        const row = document.createElement('section');

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'question-block';
        button.textContent = `${index + 1}. ${question.text}`;

        const answers = document.createElement('div');
        answers.className = 'answer-list';

        row.append(button, answers);
        area.append(row);

        rows.push({ button, answers, done: false });

        button.addEventListener('click', () => {
            if (finished) {
                showReview(index);
            } else if (!rows[index].done) {
                openQuestion(index);
            }
        });
    });
}

function openQuestion(index) {
    status.textContent = 'Выберите один ответ';

    rows.forEach(item => {
        item.button.disabled = true;
    });

    const answers = order[index].answers.map((text, id) => ({
        text,
        id
    }));

    shuffle(answers).forEach(answer => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'answer-block';
        button.textContent = answer.text;

        button.addEventListener('click', () => {
            chooseAnswer(index, answer.id, button);
        });

        rows[index].answers.append(button);
    });
}

function chooseAnswer(index, answerId, chosen) {
    const question = order[index];
    const row = rows[index];

    if (row.done) return;
    row.done = true;

    const correct = question.correct.includes(answerId);
    const blocks = [...row.answers.children];

    blocks.forEach(block => {
        block.disabled = true;
    });

    chosen.classList.add(correct ? 'is-correct' : 'is-wrong');

    if (correct) {
        score++;

        const explanation = document.createElement('span');
        explanation.className = 'answer-explanation';
        explanation.textContent = question.explanation;
        chosen.append(explanation);
    }

    status.textContent = correct
        ? 'Верно! Прочитайте пояснение.'
        : 'Неверно. Правильный ответ можно посмотреть после завершения теста.';

    later(() => {
        const marker = document.createElement('span');
        marker.className = correct ? 'correct-marker' : 'wrong-marker';
        marker.textContent = correct ? ' ✓' : ' ✕';
        row.button.append(marker);

        const leaving = correct
            ? blocks.filter(block => block !== chosen)
            : blocks;

        leaving.forEach((block, i) => {
            block.style.setProperty('--delay', `${i * 240}ms`);
            block.classList.add('is-leaving');
        });

        const departureTime = (leaving.length - 1) * 240 + 650;

        later(() => {
            if (correct) {
                chosen.classList.add('is-fading');
                later(() => finishQuestion(index), 450);
            } else {
                finishQuestion(index);
            }
        }, departureTime);
    }, 2500);
}

function finishQuestion(index) {
    rows[index].answers.replaceChildren();
    answered++;
    updateProgress();

    finished = answered === order.length;

    rows.forEach(item => {
        item.button.disabled = !finished && item.done;
    });

    if (finished) {
        status.textContent = 'Вопросы закончились';
        result.textContent =
            `Правильных ответов: ${score} из ${order.length}. ` +
            'Нажмите на вопрос, чтобы посмотреть правильный ответ и пояснение.';
        result.hidden = false;
    } else {
        status.textContent = 'Выберите следующий вопрос';
    }
}

function showReview(index) {
    rows.forEach(item => {
        item.answers.replaceChildren();
    });

    const question = order[index];

    const review = document.createElement('div');
    review.className = 'review-block';

    const title = document.createElement('strong');
    title.textContent = question.correct.length > 1
        ? 'Правильные варианты (достаточно любого одного):'
        : 'Правильный ответ:';

    const list = document.createElement('ul');

    question.correct.forEach(id => {
        const item = document.createElement('li');
        item.textContent = question.answers[id];
        list.append(item);
    });

    const explanation = document.createElement('p');
    explanation.textContent = question.explanation;

    review.append(title, list, explanation);
    rows[index].answers.append(review);
}

restart.addEventListener('click', startQuiz);
startQuiz();