class DisjointSets:
    def __init__(self, members):
        self.parents = {member: member for member in members}

    def find(self, member):
        while self.parents[member] != member:
            self.parents[member] = self.parents[self.parents[member]]
            member = self.parents[member]
        return member

    def join(self, one, other):
        self.parents[self.find(one)] = self.find(other)

    def sets(self):
        members = {}
        for member in self.parents:
            members.setdefault(self.find(member), []).append(member)
        return list(members.values())
