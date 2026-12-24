"""Web links. Needs the packages of requirements.txt, so CI skips this."""

import pytest

pytest.importorskip("marker")
pytest.importorskip("pypdfium2")


@pytest.fixture
def links(conversion):
    from marker_backend import links

    return links


@pytest.mark.parametrize(
    "html, restored",
    [
        ('<a href="#">Our web-site</a>', '<a href="https://a.nl">Our web-site</a>'),
        # The same words with different addresses, then used again
        (
            '<a href="#">here</a> <a href="">here</a> <a href="#">here</a>',
            '<a href="https://b.nl">here</a> <a href="https://c.nl">here</a> <a href="https://b.nl">here</a>',
        ),
        # Half of a link that goes on in the next line
        ('<a href="#">the long title</a>', '<a href="https://d.nl">the long title</a>'),
        # Not the shorter "docling", which is also in it
        ('<a href="#">git.nl/docling</a>', '<a href="https://f.nl">git.nl/docling</a>'),
        ('<a href="#">unknown</a> <a href="https://x.nl">x.nl</a>', 'unknown <a href="https://x.nl">x.nl</a>'),
    ],
)
def test_restore_links(links, html, restored):
    found = [
        links.Link("our website ", "https://a.nl"),
        links.Link("here", "https://b.nl"),
        links.Link("here", "https://c.nl"),
        links.Link("the long", "https://d.nl"),
        links.Link("title", "https://d.nl"),
        links.Link("docling", "https://e.nl"),
        links.Link("g pgy git.nl/docling. ", "https://f.nl"),
    ]
    assert links.restore_links(html, found) == restored
