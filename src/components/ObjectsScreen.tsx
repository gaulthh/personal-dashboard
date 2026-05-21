import { useState, useEffect } from "react";
import type { Person, Book, TrainingProgram } from "@/types/objects";
import { listPeople, listBooks, listTrainingPrograms } from "@/lib/tauri-api";
import { PersonCard } from "@/components/PersonCard";
import { PersonForm } from "@/components/PersonForm";
import { BookCard } from "@/components/BookCard";
import { BookForm } from "@/components/BookForm";
import { TrainingProgramCard } from "@/components/TrainingProgramCard";
import { TrainingProgramForm } from "@/components/TrainingProgramForm";

type ObjectTab = "people" | "books" | "programs";

export function ObjectsScreen() {
  const [objectTab, setObjectTab] = useState<ObjectTab>("people");

  return (
    <div className="flex flex-col h-full">
      {/* Sub-tabs */}
      <div className="flex border-b border-border bg-background px-4 gap-1 pt-2">
        {(["people", "books", "programs"] as ObjectTab[]).map((tab) => {
          const label = tab === "people" ? "Люди" : tab === "books" ? "Книги" : "Программы";
          return (
            <button
              key={tab}
              type="button"
              onClick={() => setObjectTab(tab)}
              className={[
                "px-4 py-2 text-sm font-medium transition-colors rounded-t-md relative",
                objectTab === tab
                  ? "text-foreground after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-primary"
                  : "text-muted-foreground hover:text-foreground",
              ].join(" ")}
            >
              {label}
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-hidden">
        {objectTab === "people" && <PeopleTab />}
        {objectTab === "books" && <BooksTab />}
        {objectTab === "programs" && <ProgramsTab />}
      </div>
    </div>
  );
}

function PeopleTab() {
  const [people, setPeople] = useState<Person[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    listPeople()
      .then((list) => {
        setPeople(list.sort((a, b) => a.name.localeCompare(b.name, "ru")));
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const selectedPerson = people.find((p) => p.id === selectedId);
  const showForm = isNew || selectedId !== null;

  function openNew() {
    setSelectedId(null);
    setIsNew(true);
  }

  function handleSave(saved: Person) {
    setPeople((prev) => {
      const exists = prev.find((p) => p.id === saved.id);
      const updated = exists
        ? prev.map((p) => (p.id === saved.id ? saved : p))
        : [...prev, saved];
      return updated.sort((a, b) => a.name.localeCompare(b.name, "ru"));
    });
    setSelectedId(saved.id);
    setIsNew(false);
  }

  function handleDelete(id: string) {
    setPeople((prev) => prev.filter((p) => p.id !== id));
    setSelectedId(null);
    setIsNew(false);
  }

  function handleCancel() {
    setIsNew(false);
    setSelectedId(null);
  }

  return (
    <div className="flex h-full">
      {/* List panel */}
      <div className="w-64 flex-shrink-0 border-r border-border flex flex-col">
        <div className="p-3 border-b border-border">
          <button
            type="button"
            onClick={openNew}
            className="w-full px-3 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors"
          >
            + Добавить человека
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
          {loading && (
            <p className="text-xs text-muted-foreground text-center py-4">Загрузка…</p>
          )}
          {!loading && people.length === 0 && (
            <p className="text-xs text-muted-foreground text-center py-4">
              Список пуст. Добавьте первого человека.
            </p>
          )}
          {people.map((person) => (
            <PersonCard
              key={person.id}
              person={person}
              selected={person.id === selectedId}
              onClick={() => {
                setSelectedId(person.id);
                setIsNew(false);
              }}
            />
          ))}
        </div>
      </div>

      {/* Detail panel */}
      <div className="flex-1 overflow-y-auto p-6">
        {showForm ? (
          <PersonForm
            key={isNew ? "new" : selectedId ?? "none"}
            person={isNew ? undefined : selectedPerson}
            onSave={handleSave}
            onDelete={handleDelete}
            onCancel={handleCancel}
          />
        ) : (
          <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
            Выберите человека из списка или добавьте нового
          </div>
        )}
      </div>
    </div>
  );
}

function BooksTab() {
  const [books, setBooks] = useState<Book[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    listBooks()
      .then((list) => {
        setBooks(list.sort((a, b) => a.title.localeCompare(b.title, "ru")));
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const selectedBook = books.find((b) => b.id === selectedId);
  const showForm = isNew || selectedId !== null;

  function openNew() {
    setSelectedId(null);
    setIsNew(true);
  }

  function handleSave(saved: Book) {
    setBooks((prev) => {
      const exists = prev.find((b) => b.id === saved.id);
      const updated = exists
        ? prev.map((b) => (b.id === saved.id ? saved : b))
        : [...prev, saved];
      return updated.sort((a, b) => a.title.localeCompare(b.title, "ru"));
    });
    setSelectedId(saved.id);
    setIsNew(false);
  }

  function handleDelete(id: string) {
    setBooks((prev) => prev.filter((b) => b.id !== id));
    setSelectedId(null);
    setIsNew(false);
  }

  function handleCancel() {
    setIsNew(false);
    setSelectedId(null);
  }

  return (
    <div className="flex h-full">
      <div className="w-64 flex-shrink-0 border-r border-border flex flex-col">
        <div className="p-3 border-b border-border">
          <button
            type="button"
            onClick={openNew}
            className="w-full px-3 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors"
          >
            + Добавить книгу
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
          {loading && (
            <p className="text-xs text-muted-foreground text-center py-4">Загрузка…</p>
          )}
          {!loading && books.length === 0 && (
            <p className="text-xs text-muted-foreground text-center py-4">
              Список пуст. Добавьте первую книгу.
            </p>
          )}
          {books.map((book) => (
            <BookCard
              key={book.id}
              book={book}
              selected={book.id === selectedId}
              onClick={() => {
                setSelectedId(book.id);
                setIsNew(false);
              }}
            />
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {showForm ? (
          <BookForm
            key={isNew ? "new" : selectedId ?? "none"}
            book={isNew ? undefined : selectedBook}
            onSave={handleSave}
            onDelete={handleDelete}
            onCancel={handleCancel}
          />
        ) : (
          <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
            Выберите книгу из списка или добавьте новую
          </div>
        )}
      </div>
    </div>
  );
}

function ProgramsTab() {
  const [programs, setPrograms] = useState<TrainingProgram[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    listTrainingPrograms()
      .then((list) => {
        setPrograms(list.sort((a, b) => a.name.localeCompare(b.name, "ru")));
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const selectedProgram = programs.find((p) => p.id === selectedId);
  const showForm = isNew || selectedId !== null;

  function openNew() {
    setSelectedId(null);
    setIsNew(true);
  }

  function handleSave(saved: TrainingProgram) {
    setPrograms((prev) => {
      const exists = prev.find((p) => p.id === saved.id);
      const updated = exists
        ? prev.map((p) => (p.id === saved.id ? saved : p))
        : [...prev, saved];
      return updated.sort((a, b) => a.name.localeCompare(b.name, "ru"));
    });
    setSelectedId(saved.id);
    setIsNew(false);
  }

  function handleDelete(id: string) {
    setPrograms((prev) => prev.filter((p) => p.id !== id));
    setSelectedId(null);
    setIsNew(false);
  }

  function handleCancel() {
    setIsNew(false);
    setSelectedId(null);
  }

  return (
    <div className="flex h-full">
      <div className="w-64 flex-shrink-0 border-r border-border flex flex-col">
        <div className="p-3 border-b border-border">
          <button
            type="button"
            onClick={openNew}
            className="w-full px-3 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors"
          >
            + Добавить программу
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
          {loading && (
            <p className="text-xs text-muted-foreground text-center py-4">Загрузка…</p>
          )}
          {!loading && programs.length === 0 && (
            <p className="text-xs text-muted-foreground text-center py-4">
              Список пуст. Добавьте первую программу.
            </p>
          )}
          {programs.map((program) => (
            <TrainingProgramCard
              key={program.id}
              program={program}
              selected={program.id === selectedId}
              onClick={() => {
                setSelectedId(program.id);
                setIsNew(false);
              }}
            />
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {showForm ? (
          <TrainingProgramForm
            key={isNew ? "new" : selectedId ?? "none"}
            program={isNew ? undefined : selectedProgram}
            onSave={handleSave}
            onDelete={handleDelete}
            onCancel={handleCancel}
          />
        ) : (
          <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
            Выберите программу из списка или добавьте новую
          </div>
        )}
      </div>
    </div>
  );
}
